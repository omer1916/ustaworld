// Ustaworld · mesajlar: kişiler arası, topluluk ve proje sohbetleri
// Sohbet anahtarı: "u:<küçük id>:<büyük id>" · "c:<topluluk>" · "p:<proje>". Erişim her istekte yeniden denetlenir:
// topluluktan ya da projeden ayrılan kişi sohbeti artık okuyamaz ve yazamaz.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;

public static class Chat
{
    private const int PerConv = 40;
    private const int MaxDirect = 100;
    private static readonly Regex RxUser = new Regex(@"\Au:([0-9]{1,9}):([0-9]{1,9})\z");
    private static readonly Regex RxProject = new Regex(@"\Ap:([0-9]{1,9})\z");

    private static string Direct(int a, int b) { return "u:" + Math.Min(a, b) + ":" + Math.Max(a, b); }

    // Kişi bu sohbeti kullanabiliyor mu; bire birde karşı taraf other'a yazılır
    private static void Require(SqlConnection conn, int me, string conv, out int other)
    {
        other = 0;
        Match m = RxUser.Match(conv);
        if (m.Success)
        {
            int a = int.Parse(m.Groups[1].Value), b = int.Parse(m.Groups[2].Value);
            if (a < b && (a == me || b == me)) { other = a == me ? b : a; return; }
        }
        else if (conv.StartsWith("c:") && Social.Communities.ContainsKey(conv.Substring(2)))
        {
            if (Social.IsMember(conn, me, conv.Substring(2)) || Teams.RolesOf(conn, me).ContainsKey(conv.Substring(2))) return;
        }
        else if ((m = RxProject.Match(conv)).Success && Items.Linked(conn, int.Parse(m.Groups[1].Value), me, "member")) return;
        throw new ApiException(403, Api.Err("Bu sohbete erişimin yok."));
    }

    private static string ConvOf(Dictionary<string, object> d) { return Api.Clean(Api.Str(d, "conv"), 40); }

    private static void Touch(SqlConnection conn, int user, string conv, long read)
    {
        using (SqlCommand cmd = new SqlCommand(
            "MERGE dbo.ConvReads WITH (HOLDLOCK) AS t USING (SELECT @u AS UserId, @c AS Conv) AS s ON t.UserId = s.UserId AND t.Conv = s.Conv " +
            "WHEN MATCHED THEN UPDATE SET TouchedAt = SYSUTCDATETIME(), LastId = CASE WHEN @r > t.LastId THEN @r ELSE t.LastId END " +
            "WHEN NOT MATCHED THEN INSERT (UserId, Conv, LastId) VALUES (@u, @c, @r);", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = conv;
            cmd.Parameters.AddWithValue("@r", read);
            cmd.ExecuteNonQuery();
        }
    }

    private static Dictionary<string, object> Msg(SqlDataReader rd, HashSet<int> ids)
    {
        Dictionary<string, object> m = new Dictionary<string, object>();
        m["id"] = rd.GetInt64(0); m["conv"] = rd.GetString(1); m["from"] = rd.GetInt32(2); m["text"] = rd.GetString(3); m["ts"] = Api.Ms(rd.GetDateTime(6));
        string key = rd.GetString(4);
        if (key.Length > 0) { m["src"] = People.Src(key); m["file"] = rd.GetString(5); m["pdf"] = Uploads.IsPdf(key); }
        ids.Add(rd.GetInt32(2));
        return m;
    }

    /* ---------- sohbet listesi, son mesajlar ve okunmamış sayıları ----------
       after > 0 ise yalnızca o mesajdan sonrakiler gelir (yoklama). */
    public static Dictionary<string, object> Load(SqlConnection conn, int me, long after, HashSet<int> ids)
    {
        List<object> convs = new List<object>();
        List<string> keys = new List<string>();
        Dictionary<string, Dictionary<string, object>> byKey = new Dictionary<string, Dictionary<string, object>>();
        using (SqlCommand cmd = new SqlCommand(
            // Topluluk ve proje sohbetleri: ilk görüldüğünde eski mesajlar okunmuş sayılır
            "DECLARE @g TABLE (Conv VARCHAR(40) PRIMARY KEY); " +
            "INSERT INTO @g SELECT 'c:' + Community FROM dbo.Memberships WHERE UserId = @me AND Status = 'member' UNION SELECT 'c:' + Community FROM dbo.CommunityRoles WHERE UserId = @me " +
            "UNION SELECT 'p:' + CAST(l.ItemId AS VARCHAR(10)) FROM dbo.ItemLinks l JOIN dbo.Items i ON i.Id = l.ItemId WHERE l.UserId = @me AND l.Kind = 'member' AND i.Kind = 'project'; " +
            "INSERT INTO dbo.ConvReads (UserId, Conv, LastId) SELECT @me, g.Conv, ISNULL((SELECT MAX(Id) FROM dbo.Messages m WHERE m.Conv = g.Conv), 0) FROM @g g " +
            "WHERE NOT EXISTS (SELECT 1 FROM dbo.ConvReads r WHERE r.UserId = @me AND r.Conv = g.Conv); " +
            "SELECT r.Conv, r.LastId, r.Muted, (SELECT COUNT(*) FROM (SELECT TOP 100 m.Id FROM dbo.Messages m WHERE m.Conv = r.Conv AND m.Id > r.LastId AND m.UserId <> @me) z) FROM " +
            "(SELECT q.* FROM (SELECT TOP (" + MaxDirect + ") k.* FROM dbo.ConvReads k WHERE k.UserId = @me AND k.Conv LIKE 'u:%' AND EXISTS (SELECT 1 FROM dbo.Messages m WHERE m.Conv = k.Conv) ORDER BY k.TouchedAt DESC) q " +
            "UNION ALL SELECT r2.* FROM dbo.ConvReads r2 JOIN @g g ON g.Conv = r2.Conv WHERE r2.UserId = @me) r", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    string c = rd.GetString(0);
                    if (c.StartsWith("c:") && !Social.Communities.ContainsKey(c.Substring(2))) continue;
                    Dictionary<string, object> o = new Dictionary<string, object>();
                    o["id"] = c; o["read"] = rd.GetInt64(1); o["muted"] = rd.GetBoolean(2); o["unread"] = rd.GetInt32(3);
                    Match m = RxUser.Match(c);
                    if (m.Success) { int a = int.Parse(m.Groups[1].Value), b = int.Parse(m.Groups[2].Value); int w = a == me ? b : a; o["with"] = w; ids.Add(w); }
                    convs.Add(o); keys.Add(c); byKey[c] = o;
                }
        }
        List<object> messages = new List<object>();
        if (keys.Count > 0)
            using (SqlCommand cmd = new SqlCommand())
            {
                cmd.Connection = conn;
                cmd.Parameters.AddWithValue("@after", after);
                cmd.CommandText = "SELECT x.Id, x.Conv, x.UserId, x.Body, x.FileKey, x.FileName, x.CreatedAt FROM (SELECT m.*, ROW_NUMBER() OVER (PARTITION BY m.Conv ORDER BY m.Id DESC) AS N " +
                    "FROM dbo.Messages m WHERE m.Id > @after AND m.Conv IN (" + Teams.InList(cmd, "c", keys, 40) + ")) x WHERE x.N <= " + PerConv + " ORDER BY x.Id";
                using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) messages.Add(Msg(rd, ids));
            }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["convs"] = convs; r["messages"] = messages;
        return r;
    }

    // Açık sayfanın düzenli yoklaması: yeni mesajlar ve bildirimler
    public static object Poll(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("poll:" + me, 60, 60);
        long after;
        if (!long.TryParse(Api.Str(d, "after"), out after) || after < 0) after = 0;
        HashSet<int> ids = new HashSet<int>();
        Dictionary<string, object> r = People.Ok();
        r["chat"] = Load(conn, me, after, ids);
        r["notices"] = People.Notices(conn, me, ids);
        r["people"] = People.Cards(conn, ids);
        return r;
    }

    public static object Send(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("msg:" + me, 30, 60);
        string conv = ConvOf(d);
        int to;
        if (int.TryParse(Api.Str(d, "to"), out to) && to > 0 && to != me) conv = Direct(me, to);
        int other;
        Require(conn, me, conv, out other);
        string text = Api.Clean(Api.Str(d, "text"), 2000), key = Api.Str(d, "key"), name = Api.Clean(Api.Str(d, "name"), 80).Replace('\n', ' ');
        if (key.Length > 0 && !Uploads.IsFile(key)) throw new ApiException(400, Api.Err("Geçersiz dosya."));
        if (text.Length == 0 && key.Length == 0) throw new ApiException(400, Api.Err("Mesaj boş olamaz."));
        if (other > 0)
        {
            if (Accounts.ById(conn, other) == null) throw new ApiException(404, Api.Err("Bu hesap artık yok."));
            if (People.Blocked(conn, me, other)) throw new ApiException(403, Api.Err("Bu kişiye mesaj gönderemezsin."));
            using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.ConvReads WHERE UserId = @me AND Conv = @c", conn))
            {
                cmd.Parameters.AddWithValue("@me", me);
                cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = conv;
                if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) Guard.Limit("dm-new:" + me, 20, 86400);      // tanımadığı çok kişiye toplu mesaj atılamasın
            }
        }
        if (key.Length > 0 && !Uploads.Attach(conn, null, me, key, Uploads.OfUser)) throw new ApiException(400, Api.Err("Dosya bulunamadı; yeniden seç."));
        long id;
        using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Messages (Conv, UserId, Body, FileKey, FileName) OUTPUT INSERTED.Id VALUES (@c, @me, @b, @k, @n)", conn))
        {
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = conv;
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@b", SqlDbType.NVarChar, 2000).Value = text;
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = key;
            cmd.Parameters.Add("@n", SqlDbType.NVarChar, 80).Value = name;
            id = Convert.ToInt64(cmd.ExecuteScalar());
        }
        Touch(conn, me, conv, id);
        if (other > 0) Touch(conn, other, conv, 0);
        HashSet<int> ids = new HashSet<int>();
        long after;
        if (!long.TryParse(Api.Str(d, "after"), out after) || after < 0) after = id - 1;
        Dictionary<string, object> r = People.Ok();
        r["conv"] = conv; r["id"] = id;
        r["chat"] = Load(conn, me, after, ids);
        r["people"] = People.Cards(conn, ids);
        return r;
    }

    public static object Older(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string conv = ConvOf(d);
        int other;
        Require(conn, me, conv, out other);
        long before;
        if (!long.TryParse(Api.Str(d, "before"), out before) || before <= 0) before = long.MaxValue;
        HashSet<int> ids = new HashSet<int>();
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT TOP (" + PerConv + ") Id, Conv, UserId, Body, FileKey, FileName, CreatedAt FROM dbo.Messages WHERE Conv = @c AND Id < @b ORDER BY Id DESC", conn))
        {
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = conv;
            cmd.Parameters.AddWithValue("@b", before);
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) list.Add(Msg(rd, ids));
        }
        list.Reverse();
        Dictionary<string, object> r = People.Ok();
        r["messages"] = list; r["more"] = list.Count == PerConv; r["people"] = People.Cards(conn, ids);
        return r;
    }

    public static object Read(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        long id;
        if (!long.TryParse(Api.Str(d, "id"), out id)) id = 0;
        return Mark(conn, me, d, "LastId = CASE WHEN @v > LastId THEN @v ELSE LastId END", id);
    }

    public static object Mute(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        return Mark(conn, Api.RequireUser(ctx, conn), d, "Muted = @v", Api.Bool(d, "on") ? 1 : 0);
    }

    /* ---------- mesaj şikâyeti ----------
       Bildiren kişi sohbette olmalı. Şikâyete yalnızca seçilen mesaj kopyalanır; sohbetin geri kalanı yöneticiye açılmaz. */
    public static void Reported(SqlConnection conn, int me, long id, Dictionary<string, object> x)
    {
        string conv, key;
        using (SqlCommand cmd = new SqlCommand("SELECT Conv, UserId, Body, FileKey, FileName FROM dbo.Messages WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                if (!rd.Read()) throw new ApiException(404, Api.Err("Mesaj bulunamadı."));
                conv = rd.GetString(0); key = rd.GetString(3);
                x["user"] = rd.GetInt32(1); x["message"] = rd.GetString(2); x["file"] = key; x["fileName"] = key.Length > 0 ? rd.GetString(4) : ""; x["pdf"] = Uploads.IsPdf(key);
            }
        }
        int other;
        Require(conn, me, conv, out other);
        if ((int)x["user"] == me) throw new ApiException(400, Api.Err("Kendi mesajını bildiremezsin."));
        x["msg"] = id;
        x["place"] = conv[0] == 'u' ? "Özel mesaj" : conv[0] == 'c' ? "Topluluk sohbeti" : "Proje sohbeti";
    }

    // Şikâyet üzerine mesajı siler (Items.ActReport; yalnızca site yöneticisi)
    public static void Remove(SqlConnection conn, long id)
    {
        string key;
        using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.Messages OUTPUT DELETED.FileKey WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            key = cmd.ExecuteScalar() as string;
        }
        if (!string.IsNullOrEmpty(key)) { Uploads.Remove(conn, key); Uploads.Sweep(); }
    }

    // Yalnızca kendi satırı değişir
    private static object Mark(SqlConnection conn, int me, Dictionary<string, object> d, string set, long v)
    {
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.ConvReads SET " + set + " WHERE UserId = @me AND Conv = @c", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = ConvOf(d);
            cmd.Parameters.AddWithValue("@v", v);
            cmd.ExecuteNonQuery();
        }
        return People.Ok();
    }
}
