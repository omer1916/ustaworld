// Ustaworld · site yöneticisi paneli (#/yonetici): genel durum, üye listesi, üye bilgisi ve silme, topluluk ve sponsor istatistikleri, danışman atama
// Her işlemde yetki yeniden denetlenir (Teams.IsAdminUser): web.config "SiteAdmins" e-postaları değişiklik yapabilir; tag ya da yetki verilenler (dbo.SiteAdmins) okur (Teams.IsViewer) ve yetkilerini kullanır (Teams.Can).
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;

public static class Admin
{
    private const int PageSize = 50;

    private static int Require(HttpContext ctx, SqlConnection conn)
    {
        int me = Api.RequireUser(ctx, conn);
        if (!Teams.IsAdminUser(conn, me)) throw new ApiException(403, Api.Err("Bu alan yalnızca site yöneticisine açık."));
        return me;
    }

    // Site yöneticisi (boss) ya da bu yetkisi olan
    private static int Need(HttpContext ctx, SqlConnection conn, string perm, out bool boss)
    {
        int me = Api.RequireUser(ctx, conn);
        boss = Teams.IsAdminUser(conn, me);
        if (!boss && !Teams.Can(conn, me, perm)) throw new ApiException(403, Api.Err("Buna yetkin yok."));
        return me;
    }

    // Yalnızca okuyan işlemler: admin etiketi de yeter. Etiketliyse true döner.
    private static bool Look(HttpContext ctx, SqlConnection conn)
    {
        int me = Api.RequireUser(ctx, conn);
        if (Teams.IsAdminUser(conn, me)) return false;
        if (!Teams.IsViewer(conn, me)) throw new ApiException(403, Api.Err("Bu alan yalnızca site yöneticisine açık."));
        return true;
    }

    public static object Overview(HttpContext ctx, SqlConnection conn)
    {
        Look(ctx, conn);
        return Summary(conn);
    }

    // Yetkiler sekmesi: site yöneticileri ve yetki verilen hesaplar
    private static List<object> Staff(SqlConnection conn)
    {
        List<object> list = new List<object>();
        HashSet<int> admins = Teams.AdminIds(conn);
        using (SqlCommand cmd = new SqlCommand("SELECT u.Id, u.Name, u.Username, u.Email, u.EmailVerified, s.Perms, s.Tag FROM dbo.Users u LEFT JOIN dbo.SiteAdmins s ON s.UserId = u.Id " +
            "WHERE s.UserId IS NOT NULL" + (admins.Count > 0 ? " OR u.Id IN (" + string.Join(",", admins) + ")" : "") + " ORDER BY u.Name", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                bool admin = admins.Contains(rd.GetInt32(0));
                if (!admin && !rd.GetBoolean(4)) continue;   // e-postası doğrulanmamış hesabın yetkisi geçmez
                Dictionary<string, object> a = new Dictionary<string, object>();
                a["id"] = rd.GetInt32(0); a["name"] = rd.GetString(1); a["username"] = rd.GetString(2); a["email"] = rd.GetString(3); a["admin"] = admin;
                a["perms"] = admin ? new List<string>() : Access.Effective(rd.GetString(6), rd.GetString(5));
                a["extra"] = admin ? new List<string>() : Teams.SplitPerms(rd.GetString(5));
                a["tag"] = admin ? "" : rd.GetString(6);
                list.Add(a);
            }
        return list;
    }

    private static Dictionary<string, object> Summary(SqlConnection conn)
    {
        Dictionary<string, object> r = new Dictionary<string, object>();
        Dictionary<string, object> n = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT (SELECT COUNT(*) FROM dbo.Users) AS users, " +
            "(SELECT COUNT(*) FROM dbo.Users WHERE EmailVerified = 1) AS verified, " +
            "(SELECT COUNT(*) FROM dbo.Users WHERE CreatedAt > DATEADD(DAY, -7, SYSUTCDATETIME())) AS newUsers, " +
            "(SELECT COUNT(*) FROM dbo.Users WHERE LastLoginAt > DATEADD(DAY, -7, SYSUTCDATETIME())) AS active, " +
            "(SELECT COUNT(*) FROM dbo.Posts) AS posts, " +
            "(SELECT COUNT(*) FROM dbo.Memberships WHERE Status = 'pending') AS pendingMembers, " +
            "(SELECT COUNT(*) FROM dbo.EventRsvps WHERE Status = 'pending') AS pendingRsvps, " +
            "(SELECT COUNT(*) FROM dbo.Uploads WHERE DeletedAt IS NULL) AS photos, " +
            "(SELECT ISNULL(SUM(Size), 0) FROM dbo.Uploads WHERE DeletedAt IS NULL) AS photoBytes", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
        {
            rd.Read();
            for (int i = 0; i < rd.FieldCount; i++) n[rd.GetName(i)] = Convert.ToInt64(rd.GetValue(i));
        }
        n["photoLimit"] = Uploads.StorageLimit;
        List<object> advisors = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT cr.Community, u.Id, u.Name, u.Email FROM dbo.CommunityRoles cr JOIN dbo.Users u ON u.Id = cr.UserId " +
                                               "WHERE cr.Role = 'advisor' ORDER BY cr.CreatedAt", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                Dictionary<string, object> a = new Dictionary<string, object>();
                a["community"] = rd.GetString(0); a["id"] = rd.GetInt32(1); a["name"] = rd.GetString(2); a["email"] = rd.GetString(3);
                advisors.Add(a);
            }
        r["ok"] = true; r["counts"] = n; r["advisors"] = advisors; r["staff"] = Staff(conn); r["access"] = Access.State(conn);
        r["mail"] = Mail.Configured; r["mailErrors"] = Mail.LastErrors(5); r["photos"] = R2.Configured;
        return r;
    }

    // "Yüklenen dosya" kartının dökümü: türe göre yalnızca sayı ve boyut döner; dosyanın adresi, sahibi ya da içeriği dönmez.
    // Toplam, Summary'deki photos ve photoBytes ile aynı kümedir (DeletedAt IS NULL).
    public static object Files(HttpContext ctx, SqlConnection conn)
    {
        Look(ctx, conn);
        Dictionary<string, long[]> sums = new Dictionary<string, long[]>();
        Dictionary<string, long> rest = new Dictionary<string, long>();   // Items içinde aranacak dosyalar
        using (SqlCommand cmd = new SqlCommand(
            "SELECT CASE WHEN u.PostId IS NULL THEN 'idle' WHEN u.PostId = " + Uploads.OfCommunity + " THEN 'community' " +
            "WHEN u.PostId > 0 AND u.ObjectKey LIKE '%.mp4' THEN 'video' WHEN u.PostId > 0 THEN 'post' WHEN u.PostId <> " + Uploads.OfUser + " THEN 'event' " +
            "WHEN EXISTS (SELECT 1 FROM dbo.Prefs p WHERE p.UserId = u.UserId AND u.ObjectKey IN (p.Photo, p.Cover)) THEN 'profile' " +
            "WHEN EXISTS (SELECT 1 FROM dbo.Messages m WHERE m.UserId = u.UserId AND m.FileKey = u.ObjectKey) THEN 'message' ELSE '' END, u.ObjectKey, u.Size " +
            "FROM dbo.Uploads u WHERE u.DeletedAt IS NULL", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                if (rd.GetString(0).Length == 0) rest[rd.GetString(1)] = rd.GetInt64(2);
                else Tally(sums, rd.GetString(0), rd.GetInt64(2));
            }
        if (rest.Count > 0)
        {
            using (SqlCommand cmd = new SqlCommand("SELECT Kind, Data FROM dbo.Items WHERE Kind IN ('page', 'task', 'doc', 'report') AND Data LIKE '%p/%'", conn))
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                    foreach (Match m in RxFile.Matches(rd.GetString(1).Replace("\\/", "/")))
                    {
                        long size;
                        if (!rest.TryGetValue(m.Value, out size)) continue;
                        rest.Remove(m.Value);
                        Tally(sums, rd.GetString(0), size);
                    }
            foreach (long size in rest.Values) Tally(sums, "other", size);
        }
        List<object> list = new List<object>();
        foreach (KeyValuePair<string, long[]> s in sums)
        {
            Dictionary<string, object> x = new Dictionary<string, object>();
            x["kind"] = s.Key; x["count"] = s.Value[0]; x["bytes"] = s.Value[1];
            list.Add(x);
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["files"] = list; r["limit"] = Uploads.StorageLimit;
        return r;
    }

    private static readonly Regex RxFile = new Regex(@"p/[0-9]{1,10}/[0-9]{6}/[A-Za-z0-9_-]{43}\.[a-z0-9]{3,4}");

    private static void Tally(Dictionary<string, long[]> sums, string kind, long size)
    {
        long[] v;
        if (!sums.TryGetValue(kind, out v)) sums[kind] = v = new long[2];
        v[0]++; v[1] += size;
    }

    public static object Users(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Look(ctx, conn);
        string q = Api.Clean(Api.Str(d, "q"), 60);
        int page;
        if (!int.TryParse(Api.Str(d, "page"), out page) || page < 0 || page > 10000) page = 0;
        string like = "%" + q.Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]") + "%";
        List<object> list = new List<object>();
        Dictionary<int, string> granted = Teams.TagNames(conn);
        int total;
        using (SqlCommand cmd = new SqlCommand(
            "SELECT COUNT(*) FROM dbo.Users u WHERE " + Match + "; " +
            "SELECT x.Id, x.Username, x.Name, x.Email, x.Dept, x.StudentNo, x.EduKind, x.EmailVerified, x.CreatedAt, x.LastLoginAt FROM (" +
            "SELECT u.*, ROW_NUMBER() OVER (ORDER BY u.Id DESC) AS N FROM dbo.Users u WHERE " + Match + ") x " +
            "WHERE x.N > @from AND x.N <= @from + " + PageSize + " ORDER BY x.N", conn))
        {
            cmd.Parameters.Add("@all", SqlDbType.Bit).Value = q.Length == 0;
            cmd.Parameters.Add("@q", SqlDbType.NVarChar, 200).Value = like;
            cmd.Parameters.Add("@from", SqlDbType.Int).Value = page * PageSize;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                rd.Read(); total = rd.GetInt32(0); rd.NextResult();
                while (rd.Read())
                {
                    Dictionary<string, object> u = new Dictionary<string, object>();
                    u["id"] = rd.GetInt32(0); u["username"] = rd.GetString(1); u["name"] = rd.GetString(2); u["email"] = rd.GetString(3);
                    u["dept"] = rd.GetString(4); u["studentNo"] = rd.GetString(5); u["kind"] = rd.GetString(6); u["verified"] = rd.GetBoolean(7);
                    u["created"] = Api.Ms(rd.GetDateTime(8)); u["last"] = rd.IsDBNull(9) ? 0 : Api.Ms(rd.GetDateTime(9));
                    u["admin"] = rd.GetBoolean(7) && Teams.IsSiteAdmin(rd.GetString(3));
                    u["tag"] = !(bool)u["admin"] && granted.ContainsKey(rd.GetInt32(0));
                    u["tagName"] = (bool)u["tag"] ? granted[rd.GetInt32(0)] : "";
                    list.Add(u);
                }
            }
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["users"] = list; r["total"] = total; r["page"] = page; r["size"] = PageSize;
        return r;
    }

    private const string Match = "(@all = 1 OR u.Name LIKE @q OR u.Username LIKE @q OR u.Email LIKE @q OR u.StudentNo LIKE @q)";

    private static Accounts.User Member(SqlConnection conn, Dictionary<string, object> d)
    {
        Accounts.User u = Accounts.ById(conn, Teams.UserOf(d));
        if (u == null) throw new ApiException(404, Api.Err("Üye bulunamadı; silinmiş olabilir."));
        return u;
    }

    // Üyenin bilgi kartı: hesap bilgileri, toplulukları, görevleri ve içerik sayıları
    public static object UserInfo(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        bool hide = Look(ctx, conn) && !Teams.Can(conn, Api.RequireUser(ctx, conn), "private");
        Accounts.User u = Member(conn, d);
        Dictionary<string, object> p = Accounts.Public(u);
        p.Remove("algo"); p["id"] = u.Id;
        if (hide) { p["phone"] = ""; p["note"] = ""; }   // telefon ve kayıt notu ayrı bir yetkidir
        p["tagId"] = u.Tag; p["extra"] = Teams.SplitPerms(u.Perms); p["granted"] = Accounts.IsTagged(u);
        List<object> comms = new List<object>();
        Dictionary<string, object> n = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT Community, Status FROM dbo.Memberships WHERE UserId = @u ORDER BY CreatedAt; " +
            "SELECT (SELECT COUNT(*) FROM dbo.Posts WHERE UserId = @u) AS posts, " +
            "(SELECT COUNT(*) FROM dbo.EventRsvps WHERE UserId = @u AND Status = 'going') AS events, " +
            "(SELECT COUNT(*) FROM dbo.Items WHERE Kind = 'report' AND OwnerId = @u) AS reports", conn))
        {
            cmd.Parameters.AddWithValue("@u", u.Id);
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                while (rd.Read())
                {
                    Dictionary<string, object> c = new Dictionary<string, object>();
                    c["id"] = rd.GetString(0); c["status"] = rd.GetString(1);
                    comms.Add(c);
                }
                rd.NextResult(); rd.Read();
                for (int i = 0; i < rd.FieldCount; i++) n[rd.GetName(i)] = rd.GetInt32(i);
            }
        }
        p["bio"] = ""; p["photo"] = ""; p["cover"] = "";
        using (SqlCommand cmd = new SqlCommand("SELECT Bio, Photo, Cover FROM dbo.Prefs WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", u.Id);
            using (SqlDataReader rd = cmd.ExecuteReader()) if (rd.Read()) { p["bio"] = rd.GetString(0); p["photo"] = People.Src(rd.GetString(1)); p["cover"] = People.Src(rd.GetString(2)); }
        }
        p["communities"] = comms; p["roles"] = Teams.Shown(Teams.RolesOf(conn, u.Id)); p["counts"] = n;
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["user"] = p;
        return r;
    }

    // Üyenin profilinde paylaştıkları: hakkında yazısı ve fotoğraflar. Diğer yöneticilerin profiline dokunulmaz.
    public static object ProfileSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        bool boss;
        int me = Need(ctx, conn, "profile", out boss);
        Accounts.User u = Member(conn, d);
        if (u.Id != me && Accounts.IsAdmin(u)) throw new ApiException(403, Api.Err("Başka bir site yöneticisinin profili buradan değiştirilemez."));
        People.Moderate(conn, u.Id, Api.Clean(Api.Str(d, "bio"), 160), Api.Bool(d, "noPhoto"), Api.Bool(d, "noCover"));
        Items.Log(conn, me, "", "@" + u.Username + " profili site yönetimi tarafından düzenlendi");
        People.Notice(conn, u.Id, "community", "Site yönetimi profilini düzenledi.", "#/profil", me, "");
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true;
        return r;
    }

    // Tag ve ek yetkileri kaydeder. tag: onaylı formdaki tagın kimliği ("" = tagsız, paneli izler), perms: tagın dışında verilenler. on = false hepsini alır.
    // Site yöneticisi her yetkiyi verir. "grant" yetkilisi yalnızca kendi yetkilerini aşmayan ve grant içermeyenleri verir; kendisine ve kendi gibi olanlara dokunamaz.
    public static object AdminSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        bool boss;
        int me = Need(ctx, conn, "grant", out boss);
        Accounts.User u = Member(conn, d);
        bool on = Api.Bool(d, "on");
        if (Accounts.IsAdmin(u)) throw new ApiException(400, Api.Err("Bu hesap zaten site yöneticisi."));
        if (on && !u.EmailVerified) throw new ApiException(400, Api.Err("Önce üyenin e-postasını doğrulaması gerekiyor."));
        if (on && u.EduKind == "sponsor") throw new ApiException(400, Api.Err("Sponsor hesabına yetki verilemez."));
        string tag = on ? Api.Str(d, "tag") : "";
        if (tag.Length > 0 && Access.TagOf(tag) == null) throw new ApiException(409, Api.Err("Bu tag artık yok; sayfayı yenile."));
        List<string> want = new List<string>();
        if (on)
            foreach (object o in Items.Seq(d, "perms"))
            {
                if (Array.IndexOf(Access.Site, o as string) < 0) throw new ApiException(400, Api.Err("Geçersiz yetki."));
                want.Add((string)o);
            }
        List<string> had = Accounts.PermsOf(u), perms = Teams.SplitPerms(string.Join(",", want));
        if (tag.Length > 0) perms.RemoveAll(delegate(string p) { return Access.TagOf(tag).Perms.Contains(p); });
        List<string> next = on ? Access.Effective(tag, string.Join(",", perms)) : new List<string>();
        if (!boss)
        {
            if (u.Id == me) throw new ApiException(403, Api.Err("Kendi yetkilerini değiştiremezsin."));
            List<string> own = Teams.PermsOf(conn, me);
            foreach (string p in had) if (p == "grant" || !own.Contains(p)) throw new ApiException(403, Api.Err("Bu kişinin yetkilerini yalnızca site yöneticisi değiştirebilir."));
            foreach (string p in next) if (p == "grant" || !own.Contains(p)) throw new ApiException(403, Api.Err("Sende olmayan bir yetkiyi ya da tag verme yetkisini veremezsin."));
        }
        using (SqlCommand cmd = new SqlCommand(on
            ? "UPDATE dbo.SiteAdmins WITH (UPDLOCK, HOLDLOCK) SET Perms = @p, Tag = @t, ById = @me WHERE UserId = @u; IF @@ROWCOUNT = 0 INSERT INTO dbo.SiteAdmins (UserId, ById, Perms, Tag) VALUES (@u, @me, @p, @t)"
            : "DELETE FROM dbo.SiteAdmins WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", u.Id);
            if (on) { cmd.Parameters.AddWithValue("@me", me); cmd.Parameters.Add("@p", SqlDbType.VarChar, 100).Value = string.Join(",", perms); cmd.Parameters.Add("@t", SqlDbType.VarChar, 20).Value = tag; }
            try { cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; throw new ApiException(409, Api.Err("Yetkiler aynı anda değiştirildi; tekrar dene.")); }
        }
        bool changed = on != u.Granted || (on && (tag != u.Tag || string.Join(",", had) != string.Join(",", next)));
        if (changed)
        {
            List<string> names = new List<string>();
            foreach (string p in next) names.Add(PermName(p));
            string all = (tag.Length > 0 ? Access.TagOf(tag).Name + " tagı · " : "") + string.Join(", ", names);
            Items.Log(conn, me, "", "@" + u.Username + (on ? " hesabının yetkileri: " + all : " hesabının tagı ve bütün yetkileri alındı"));
            People.Notice(conn, u.Id, "community", on ? "Site yetkilerin güncellendi: " + all + ". Geçerli olması için sayfayı yenile." : "Site yetkilerin kaldırıldı.", on && next.Contains("look") ? "#/yonetici" : "#/profil", me, "");
        }
        Dictionary<string, object> r = Summary(conn);
        r["on"] = on; r["tag"] = tag; r["perms"] = perms;
        return r;
    }

    // Yetki formu: paneli gören öneri kaydeder, site yöneticisi onaylar (Access.cs)
    public static object AccessSave(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Look(ctx, conn);
        Access.Save(conn, Api.RequireUser(ctx, conn), d);
        return Summary(conn);
    }

    public static object AccessApprove(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Access.Approve(conn, Require(ctx, conn), d);
        return Summary(conn);
    }

    private static string PermName(string p)
    {
        switch (p)
        {
            case "look": return "paneli izleme";
            case "task": return "yapılacaklar";
            case "content": return "paylaşımları düzenleme ve silme";
            case "report": return "şikâyetler";
            case "feedback": return "geri bildirimler";
            case "ads": return "reklam onayı";
            case "roles": return "danışman ve lider atama";
            case "grant": return "tag verme";
            case "announce": return "tüm topluluklara duyuru";
            case "sponsor": return "sponsor hesapları";
            case "pages": return "kurumsal sayfalar";
            case "profile": return "üye profili düzenleme";
            case "private": return "telefon ve kayıt notu";
            case "messages": return "bildirilen özel mesajlar";
            default: return "üye silme";
        }
    }

    // Üyeyi ve ona ait her şeyi kalıcı siler. Kendisi ve diğer site yöneticileri buradan silinemez.
    public static object UserDelete(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        bool boss;
        int me = Need(ctx, conn, "delete", out boss);
        Accounts.User u = Member(conn, d);
        if (u.Id == me) throw new ApiException(400, Api.Err("Kendi hesabını buradan silemezsin; Ayarlar'dan silebilirsin."));
        if (Accounts.IsAdmin(u)) throw new ApiException(403, Api.Err("Site yöneticisinin hesabı buradan silinemez."));
        if (!boss && Accounts.IsTagged(u)) throw new ApiException(403, Api.Err("Yetkili bir hesabı yalnızca site yöneticisi silebilir."));
        Accounts.Wipe(conn, u.Id);
        Items.Log(conn, me, "", "@" + u.Username + " hesabı site yönetimi tarafından silindi");
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true;
        return r;
    }

    /* ---------- topluluk istatistikleri ----------
       Sitede oluşturulan etkinlikler (dbo.Events) sayılır; hazır örnek etkinliklerin gerçek tarihi olmadığı için sayılmaz.
       Ay, Türkiye saatine (UTC+3) göredir. Katılım: etkinliğe onaylı ("going") kayıt. */
    private const int Months = 12;
    private const int TopSize = 20;
    private static readonly TimeSpan Tr = TimeSpan.FromHours(3);
    private static readonly System.Text.RegularExpressions.Regex RxMonth = new System.Text.RegularExpressions.Regex(@"\A20[0-9]{2}-(0[1-9]|1[0-2])\z");

    private static string MonthOf(DateTime utc) { return (utc + Tr).ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture); }

    // İçinde bulunulan ayla biten son 12 ayın ilk günü (Türkiye saati)
    private static DateTime FirstMonth()
    {
        DateTime n = DateTime.UtcNow + Tr;
        return new DateTime(n.Year, n.Month, 1).AddMonths(1 - Months);
    }

    private sealed class Stat
    {
        public int Members, Pending, Posts, Upcoming, Total, Going;
        public Dictionary<string, int> Events = new Dictionary<string, int>(), Joins = new Dictionary<string, int>();
    }

    private static void Bump(Dictionary<string, int> d, string k, int n) { int v; d.TryGetValue(k, out v); d[k] = v + n; }

    private static Dictionary<string, Stat> Stats(SqlConnection conn)
    {
        Dictionary<string, Stat> all = new Dictionary<string, Stat>();
        foreach (string c in Social.Communities.Keys) all[c] = new Stat();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT Community, SUM(CASE WHEN Status = 'member' THEN 1 ELSE 0 END), SUM(CASE WHEN Status = 'pending' THEN 1 ELSE 0 END) FROM dbo.Memberships GROUP BY Community; " +
            "SELECT Community, COUNT(*) FROM dbo.Posts WHERE Community <> '' AND CreatedAt > DATEADD(DAY, -30, SYSUTCDATETIME()) GROUP BY Community; " +
            "SELECT TOP 10000 e.Communities, e.StartAt, (SELECT COUNT(*) FROM dbo.EventRsvps r WHERE r.EventId = 'v' + CAST(e.Id AS VARCHAR(10)) AND r.Status = 'going') " +
            "FROM dbo.Events e WHERE e.StartAt >= @from ORDER BY e.StartAt DESC", conn))
        {
            cmd.Parameters.Add("@from", SqlDbType.DateTime2).Value = FirstMonth() - Tr;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                Stat s;
                while (rd.Read()) if (all.TryGetValue(rd.GetString(0), out s)) { s.Members = rd.GetInt32(1); s.Pending = rd.GetInt32(2); }
                rd.NextResult();
                while (rd.Read()) if (all.TryGetValue(rd.GetString(0), out s)) s.Posts = rd.GetInt32(1);
                rd.NextResult();
                DateTime now = DateTime.UtcNow;
                while (rd.Read())
                {
                    string m = MonthOf(rd.GetDateTime(1));
                    foreach (string c in rd.GetString(0).Split('|'))
                    {
                        if (!all.TryGetValue(c, out s)) continue;
                        Bump(s.Events, m, 1); Bump(s.Joins, m, rd.GetInt32(2));
                        s.Total++; s.Going += rd.GetInt32(2);
                        if (rd.GetDateTime(1) > now) s.Upcoming++;
                    }
                }
            }
        }
        return all;
    }

    private static Dictionary<string, object> StatOut(string id, Stat s)
    {
        Dictionary<string, object> o = new Dictionary<string, object>();
        List<object> months = new List<object>();
        DateTime first = FirstMonth();
        for (int i = 0; i < Months; i++)
        {
            string k = first.AddMonths(i).ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture);
            int e, j;
            s.Events.TryGetValue(k, out e); s.Joins.TryGetValue(k, out j);
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["m"] = k; m["events"] = e; m["going"] = j;
            months.Add(m);
        }
        o["id"] = id; o["members"] = s.Members; o["pending"] = s.Pending; o["posts"] = s.Posts; o["upcoming"] = s.Upcoming;
        o["events"] = s.Total; o["going"] = s.Going; o["months"] = months;
        return o;
    }

    // Bütün topluluklar: üye, aylık etkinlik ve katılım sayıları
    public static object Communities(HttpContext ctx, SqlConnection conn)
    {
        Look(ctx, conn);
        List<object> list = new List<object>();
        foreach (KeyValuePair<string, Stat> kv in Stats(conn)) list.Add(StatOut(kv.Key, kv.Value));
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["communities"] = list;
        return r;
    }

    // Tek topluluk: en çok katılan üyeler ve etkinlikler; month ("2026-12") verilirse yalnızca o ay
    public static object Community(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Look(ctx, conn);
        string c = Social.CommunityOf(d), month = Api.Str(d, "month");
        DateTime from = FirstMonth(), to = new DateTime(2100, 1, 1);
        if (RxMonth.IsMatch(month))
        {
            from = new DateTime(int.Parse(month.Substring(0, 4)), int.Parse(month.Substring(5, 2)), 1);
            to = from.AddMonths(1);
        }
        else month = "";
        const string Where = "e.StartAt >= @from AND e.StartAt < @to AND '|' + e.Communities + '|' LIKE '%|' + @c + '|%'";
        const string Join = "FROM dbo.EventRsvps r JOIN dbo.Events e ON r.EventId = 'v' + CAST(e.Id AS VARCHAR(10)) ";
        List<object> top = new List<object>(), events = new List<object>();
        int people;
        using (SqlCommand cmd = new SqlCommand(
            "SELECT COUNT(DISTINCT r.UserId) " + Join + "WHERE r.Status = 'going' AND " + Where + "; " +
            "SELECT TOP (" + TopSize + ") u.Id, u.Name, u.Username, u.Dept, u.StudentNo, COUNT(*), SUM(CASE WHEN e.StartAt <= SYSUTCDATETIME() THEN 1 ELSE 0 END), " +
            "MAX(CASE WHEN m.UserId IS NULL THEN 0 ELSE 1 END) " + Join + "JOIN dbo.Users u ON u.Id = r.UserId " +
            "LEFT JOIN dbo.Memberships m ON m.UserId = u.Id AND m.Community = @c AND m.Status = 'member' " +
            "WHERE r.Status = 'going' AND " + Where + " GROUP BY u.Id, u.Name, u.Username, u.Dept, u.StudentNo ORDER BY COUNT(*) DESC, u.Name; " +
            "SELECT TOP 100 e.Id, e.Title, e.StartAt, e.Capacity, (SELECT COUNT(*) FROM dbo.EventRsvps r WHERE r.EventId = 'v' + CAST(e.Id AS VARCHAR(10)) AND r.Status = 'going') " +
            "FROM dbo.Events e WHERE " + Where + " ORDER BY e.StartAt DESC", conn))
        {
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            cmd.Parameters.Add("@from", SqlDbType.DateTime2).Value = from - Tr;
            cmd.Parameters.Add("@to", SqlDbType.DateTime2).Value = to - Tr;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                rd.Read(); people = rd.GetInt32(0);
                rd.NextResult();
                while (rd.Read())
                {
                    Dictionary<string, object> u = new Dictionary<string, object>();
                    u["id"] = rd.GetInt32(0); u["name"] = rd.GetString(1); u["username"] = rd.GetString(2); u["dept"] = rd.GetString(3); u["studentNo"] = rd.GetString(4);
                    u["count"] = rd.GetInt32(5); u["past"] = rd.GetInt32(6); u["member"] = rd.GetInt32(7) == 1;
                    top.Add(u);
                }
                rd.NextResult();
                while (rd.Read())
                {
                    Dictionary<string, object> e = new Dictionary<string, object>();
                    e["id"] = "v" + rd.GetInt32(0); e["title"] = rd.GetString(1); e["start"] = Api.Ms(rd.GetDateTime(2)); e["capacity"] = rd.GetInt32(3); e["going"] = rd.GetInt32(4);
                    events.Add(e);
                }
            }
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["stat"] = StatOut(c, Stats(conn)[c]); r["month"] = month; r["people"] = people; r["top"] = top; r["events"] = events;
        return r;
    }

    /* ---------- sponsor aktifliği ----------
       Sponsorun son girişi, gönderileri, bağışları, ilan ve reklamları. "last": sponsorun kendi yaptığı son iş. */
    private static void Later(Dictionary<string, object> o, DateTime at)
    {
        long ts = Convert.ToInt64(Api.Ms(at));
        if (ts > Convert.ToInt64(o["last"])) o["last"] = ts;
    }

    public static object Sponsors(HttpContext ctx, SqlConnection conn)
    {
        Look(ctx, conn);
        List<object> list = new List<object>();
        Dictionary<int, Dictionary<string, object>> by = new Dictionary<int, Dictionary<string, object>>();
        Dictionary<int, HashSet<string>> comms = new Dictionary<int, HashSet<string>>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT i.Id, i.OwnerId, u.LastLoginAt, p.Total, p.Recent, p.LastAt FROM dbo.Items i LEFT JOIN dbo.Users u ON u.Id = i.OwnerId " +
            "OUTER APPLY (SELECT COUNT(*) AS Total, SUM(CASE WHEN x.CreatedAt > DATEADD(DAY, -30, SYSUTCDATETIME()) THEN 1 ELSE 0 END) AS Recent, MAX(x.CreatedAt) AS LastAt " +
            "FROM dbo.Posts x WHERE x.UserId = i.OwnerId) p WHERE i.Kind = 'page'; " +
            "SELECT i.OwnerId, i.Kind, i.Status, i.Community, i.CreatedAt, i.EndsAt, i.Views, i.Clicks, CASE WHEN i.Kind = 'pledge' THEN i.Data ELSE N'' END FROM dbo.Items i " +
            "WHERE i.Kind IN ('pledge', 'listing', 'ad', 'promo') AND i.OwnerId IN (SELECT OwnerId FROM dbo.Items WHERE Kind = 'page')", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
        {
            while (rd.Read())
            {
                Dictionary<string, object> o = new Dictionary<string, object>();
                foreach (string k in new string[] { "pledges", "amount", "pledgesPending", "listings", "listingsOpen", "ads", "adsLive", "views", "clicks", "communities" }) o[k] = 0;
                o["id"] = rd.GetInt32(0); o["last"] = 0L; o["login"] = rd.IsDBNull(2) ? 0L : Convert.ToInt64(Api.Ms(rd.GetDateTime(2)));
                o["posts"] = rd.IsDBNull(3) ? 0 : rd.GetInt32(3); o["posts30"] = rd.IsDBNull(4) ? 0 : rd.GetInt32(4);
                if (!rd.IsDBNull(5)) Later(o, rd.GetDateTime(5));
                by[rd.GetInt32(1)] = o; comms[rd.GetInt32(1)] = new HashSet<string>(); list.Add(o);
            }
            rd.NextResult();
            DateTime now = DateTime.UtcNow;
            while (rd.Read())
            {
                Dictionary<string, object> o;
                if (!by.TryGetValue(rd.GetInt32(0), out o)) continue;
                string kind = rd.GetString(1), status = rd.GetString(2);
                bool open = rd.IsDBNull(5) || rd.GetDateTime(5) > now;
                Later(o, rd.GetDateTime(4));
                if (kind == "pledge" && status == "approved")
                {
                    Dictionary<string, object> x = (Dictionary<string, object>)Teams.ParseAnswers(rd.GetString(8));
                    object v; int n = 0;
                    if (x.TryGetValue("approved", out v) && v is int) n = (int)v;
                    Plus(o, "pledges", 1); Plus(o, "amount", n);
                    if (comms[rd.GetInt32(0)].Add(rd.GetString(3))) Plus(o, "communities", 1);
                }
                else if (kind == "pledge" && status == "pending") Plus(o, "pledgesPending", 1);
                else if (kind == "listing") { Plus(o, "listings", 1); if (status == "live" && open) Plus(o, "listingsOpen", 1); }
                else if (kind == "ad")
                {
                    Plus(o, "views", rd.GetInt32(6)); Plus(o, "clicks", rd.GetInt32(7));
                    if (status != "draft") Plus(o, "ads", 1);
                    if (status == "live" && open) Plus(o, "adsLive", 1);
                }
            }
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["sponsors"] = list;
        return r;
    }

    private static void Plus(Dictionary<string, object> o, string k, int n) { o[k] = (int)o[k] + n; }

    // Danışman ata / kaldır. Yalnızca e-postası kodla doğrulanmış @uludag.edu.tr personeli danışman olabilir.
    public static object AdvisorSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        bool admin = Teams.IsAdminUser(conn, me);
        if (!admin && !Teams.Can(conn, me, "roles")) throw new ApiException(403, Api.Err("Danışman atama yetkin yok."));
        string c = Social.CommunityOf(d);
        string email = Api.Clean(Api.Str(d, "email"), 254).ToLowerInvariant();
        bool on = Api.Bool(d, "on");
        int id = 0; string name = ""; bool fit = false;
        using (SqlCommand cmd = new SqlCommand("SELECT Id, Name, EduKind, EmailVerified FROM dbo.Users WHERE Email = @e", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = email;
            using (SqlDataReader rd = cmd.ExecuteReader())
                if (rd.Read()) { id = rd.GetInt32(0); name = rd.GetString(1); fit = rd.GetString(2) == "personel" && rd.GetBoolean(3); }
        }
        if (id == 0) throw new ApiException(404, Api.Err("Bu e-postayla kayıtlı hesap yok. Hoca önce siteye kaydolmalı."));
        if (on && !fit) throw new ApiException(400, Api.Err("Yalnızca e-postasını doğrulamış akademik / idari personel danışman olabilir."));
        if (on && !admin && id == me) throw new ApiException(403, Api.Err("Kendini danışman yapamazsın; bunu site yöneticisi yapar."));
        int n = 0;
        using (SqlCommand cmd = new SqlCommand(on
            ? "UPDATE dbo.CommunityRoles SET Role = 'advisor' WHERE UserId = @u AND Community = @c AND Role <> 'advisor'; " +
              "IF @@ROWCOUNT = 0 INSERT INTO dbo.CommunityRoles (UserId, Community, Role) VALUES (@u, @c, 'advisor')"
            : "DELETE FROM dbo.CommunityRoles WHERE UserId = @u AND Community = @c AND Role = 'advisor'", conn))
        {
            cmd.Parameters.AddWithValue("@u", id);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            try { n = cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }   // zaten danışman ya da aynı anda gelen iki atama
        }
        if (n > 0)
        {
            Items.Log(conn, me, c, name + (on ? " danışman olarak atandı" : " danışmanlıktan alındı"));
            People.Notice(conn, id, "community", on ? "topluluğunun danışmanı oldun." : "danışmanlık görevin sona erdi.", "#/topluluk/" + c, 0, c);
        }
        Dictionary<string, object> r = Summary(conn);
        r["name"] = name;
        return r;
    }
}
