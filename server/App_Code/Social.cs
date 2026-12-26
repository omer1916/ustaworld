// Ustaworld · paylaşılan içerik: gönderiler, beğeniler, topluluk üyeliği, etkinlik katılımı
// Her istek oturum ister; kimin neyi görebileceği ve değiştirebileceği burada, sunucuda denetlenir.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;

public static class Social
{
    private const int FeedSize = 150;
    private const int PostsPerHour = 30;
    private const int MaxPhotos = 6;
    private const long MaxPhotoBytes = 15L * 1024 * 1024;          // fotoğraflar küçültülmeden saklanır
    private static readonly Dictionary<string, string> PhotoTypes = new Dictionary<string, string>
    {
        { "image/jpeg", "jpg" }, { "image/png", "png" }, { "image/webp", "webp" }, { "image/gif", "gif" }, { "application/pdf", "pdf" }
    };

    // Topluluk kataloğu (assets/js/data.js ile aynı). Herkese açık olanlara doğrudan katılınır,
    // diğerlerinde istek yöneticinin onayını bekler.
    public static readonly Dictionary<string, bool> Communities = new Dictionary<string, bool>
    {
        { "doga", true }, { "kodkahve", true }, { "bisiklet", true }, { "muzik", true },
        { "foto", false }, { "gonullu", false }
    };

    // Etkinlik kataloğu (assets/js/data.js ile aynı): düzenleyen topluluklar, kontenjan, yalnızca üyelere mi açık.
    // Kontenjanlı etkinlikte kayıt önce "pending" olur; topluluk yetkilisi onaylayınca "going".
    public sealed class EventInfo
    {
        public string[] Communities; public int Capacity; public bool MembersOnly;
        public DateTime? Start; public int Creator;                     // yalnızca sitede oluşturulan etkinliklerde (Events.cs)
        public EventInfo(int capacity, bool membersOnly, params string[] communities) { Capacity = capacity; MembersOnly = membersOnly; Communities = communities; }
    }
    public static readonly Dictionary<string, EventInfo> Events = new Dictionary<string, EventInfo>
    {
        { "e1", new EventInfo(80, false, "doga", "bisiklet") },
        { "e2", new EventInfo(60, true, "kodkahve") },
        { "e3", new EventInfo(120, false, "muzik") },
        { "e4", new EventInfo(50, false, "bisiklet") },
        { "e5", new EventInfo(30, false, "foto", "kodkahve") },
        { "e6", new EventInfo(100, false, "gonullu") },
        { "e7", new EventInfo(50, false, "doga") }
    };
    private const int MaxAnswers = 20;
    // Site yöneticisinin tüm topluluklara yaptığı duyuru, Posts.Community = '*' olarak saklanır ve herkese görünür
    private const string AllCommunities = "*";
    private static readonly string[] Visibilities = { "Herkese açık", "Topluluk üyeleri", "Arkadaşlar", "Sadece ben" };

    // Kullanıcının görebildiği gönderiler. "Arkadaşlar" ilişkisi henüz sunucuda olmadığı için şimdilik yalnızca yazar görür.
    private const string VisibleSql =
        "p.UserId = @me OR p.Visibility = N'Herkese açık' OR (p.Visibility = N'Topluluk üyeleri' AND EXISTS " +
        "(SELECT 1 FROM dbo.Memberships m WHERE m.UserId = @me AND m.Community = p.Community AND m.Status = 'member'))";

    private static Dictionary<string, object> Ok()
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["ok"] = true;
        return d;
    }

    /* ---------- okuma: akış + üyelik + katılım ---------- */
    public static object State(HttpContext ctx, SqlConnection conn)
    {
        int me = Api.RequireUser(ctx, conn);
        Dictionary<string, object> r = Ok();
        r["me"] = me;
        r["posts"] = Posts(conn, me, 0);

        Dictionary<string, object> mine = new Dictionary<string, object>();
        Dictionary<string, object> counts = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT Community, SUM(CASE WHEN Status = 'member' THEN 1 ELSE 0 END), MAX(CASE WHEN UserId = @me THEN Status END) " +
            "FROM dbo.Memberships GROUP BY Community", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    counts[rd.GetString(0)] = rd.GetInt32(1);
                    if (!rd.IsDBNull(2)) mine[rd.GetString(0)] = rd.GetString(2);
                }
        }
        r["memberships"] = mine;
        r["memberCounts"] = counts;
        r["requests"] = Requests(conn, me);

        Dictionary<string, object> rsvp = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT EventId, SUM(CASE WHEN Status = 'going' THEN 1 ELSE 0 END), SUM(CASE WHEN Status = 'interested' THEN 1 ELSE 0 END), " +
            "MAX(CASE WHEN UserId = @me THEN Status END), MAX(CASE WHEN UserId = @me THEN Answers END) FROM dbo.EventRsvps GROUP BY EventId", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Dictionary<string, object> e = new Dictionary<string, object>();
                    e["going"] = rd.GetInt32(1);
                    e["interested"] = rd.GetInt32(2);
                    e["mine"] = rd.IsDBNull(3) ? "" : rd.GetString(3);
                    e["answers"] = Teams.ParseAnswers(rd.IsDBNull(4) ? "" : rd.GetString(4));
                    rsvp[rd.GetString(0)] = e;
                }
        }
        r["rsvp"] = rsvp;
        Teams.AddTo(r, conn, me);
        Dictionary<string, string> roles = Teams.RolesOf(conn, me);
        HashSet<int> ids = new HashSet<int>();
        foreach (object p in (List<object>)r["posts"]) ids.Add((int)((Dictionary<string, object>)p)["userId"]);
        Items.AddTo(r, conn, me, roles, ids);
        r["chat"] = Chat.Load(conn, me, 0, ids);
        People.AddTo(r, conn, me, ids);
        Uploads.SweepIdle();
        return r;
    }

    // Kişinin onay bekleyen isteklerinin tarihi: c:<topluluk> · e:<etkinlik> · p:<proje>
    private static Dictionary<string, object> Requests(SqlConnection conn, int me)
    {
        Dictionary<string, object> r = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT 'c:' + Community, CreatedAt FROM dbo.Memberships WHERE UserId = @me AND Status = 'pending' " +
            "UNION ALL SELECT 'e:' + EventId, CreatedAt FROM dbo.EventRsvps WHERE UserId = @me AND Status = 'pending' " +
            "UNION ALL SELECT 'p:' + CAST(ItemId AS VARCHAR(10)), CreatedAt FROM dbo.ItemLinks WHERE UserId = @me AND Kind = 'request'", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) r[rd.GetString(0)] = Api.Ms(rd.GetDateTime(1));
        }
        return r;
    }

    // onlyId > 0 ise yalnızca o gönderi (görünürse) döner
    private static List<object> Posts(SqlConnection conn, int me, int onlyId)
    {
        List<object> list = new List<object>();
        string sql =
            "SELECT TOP (" + FeedSize + ") p.Id, p.UserId, u.Username, u.Name, u.City, u.Dept, p.Community, p.Visibility, p.Text, p.Location, p.Feeling, " +
            "p.CreatedAt, p.EditedAt, (SELECT COUNT(*) FROM dbo.PostLikes l WHERE l.PostId = p.Id), " +
            "CASE WHEN EXISTS (SELECT 1 FROM dbo.PostLikes l WHERE l.PostId = p.Id AND l.UserId = @me) THEN 1 ELSE 0 END, p.Media, p.Kind, p.EventId " +
            "FROM dbo.Posts p JOIN dbo.Users u ON u.Id = p.UserId WHERE (" + VisibleSql + ")" +
            (onlyId > 0 ? " AND p.Id = @id" : "") + " ORDER BY p.CreatedAt DESC";
        using (SqlCommand cmd = new SqlCommand(sql, conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            if (onlyId > 0) cmd.Parameters.AddWithValue("@id", onlyId);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Dictionary<string, object> p = new Dictionary<string, object>();
                    p["id"] = rd.GetInt32(0); p["userId"] = rd.GetInt32(1); p["username"] = rd.GetString(2); p["name"] = rd.GetString(3);
                    p["city"] = rd.GetString(4); p["dept"] = rd.GetString(5); p["community"] = rd.GetString(6); p["visibility"] = rd.GetString(7);
                    p["text"] = rd.GetString(8); p["location"] = rd.GetString(9); p["feeling"] = rd.GetString(10);
                    p["ts"] = Api.Ms(rd.GetDateTime(11)); p["edited"] = !rd.IsDBNull(12);
                    p["likes"] = rd.GetInt32(13); p["liked"] = rd.GetInt32(14) == 1;
                    List<object> media = new List<object>();
                    foreach (string key in SplitMedia(rd.GetString(15))) { Dictionary<string, object> m = new Dictionary<string, object>(); m["key"] = key; m["src"] = R2.PublicUrl(key); media.Add(m); }
                    p["media"] = media;
                    p["kind"] = rd.GetString(16); p["event"] = rd.GetString(17);
                    list.Add(p);
                }
        }
        return list;
    }

    private static object OnePost(SqlConnection conn, int me, int id)
    {
        List<object> l = Posts(conn, me, id);
        if (l.Count == 0) throw new ApiException(404, Api.Err("Gönderi bulunamadı."));
        Dictionary<string, object> r = Ok();
        r["post"] = l[0];
        return r;
    }

    public static bool IsMember(SqlConnection conn, int me, string community)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Memberships WHERE UserId = @me AND Community = @c AND Status = 'member'", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = community;
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }
    }

    private static int PostId(Dictionary<string, object> d)
    {
        int id;
        if (!int.TryParse(Api.Str(d, "id"), out id) || id <= 0) throw new ApiException(400, Api.Err("Geçersiz gönderi."));
        return id;
    }

    private static string[] SplitMedia(string s) { return s.Length == 0 ? new string[0] : s.Split('|'); }

    // İstekteki fotoğraf anahtarları (yalnızca metin dizisi, en fazla MaxPhotos)
    private static List<string> MediaKeys(Dictionary<string, object> d)
    {
        List<string> keys = new List<string>();
        object v;
        if (!d.TryGetValue("media", out v) || v == null) return keys;
        IEnumerable list = v as IEnumerable;
        if (list == null || v is string) throw new ApiException(400, Api.Err("Geçersiz fotoğraf listesi."));
        foreach (object o in list)
        {
            string k = o as string;
            if (!Uploads.IsKey(k)) throw new ApiException(400, Api.Err("Geçersiz fotoğraf."));
            if (!keys.Contains(k)) keys.Add(k);
        }
        if (keys.Count > MaxPhotos) throw new ApiException(400, Api.Err("Bir gönderiye en fazla " + MaxPhotos + " fotoğraf eklenebilir."));
        return keys;
    }

    private static void ReadPostFields(Dictionary<string, object> d, bool hasMedia, out string text, out string vis, out string location, out string feeling)
    {
        text = Api.Clean(Api.Str(d, "text"), 2100);
        if (text.Length == 0 && !hasMedia) throw new ApiException(400, Api.Err("Gönderi boş olamaz."));
        if (text.Length > 2000) throw new ApiException(400, Api.Err("Gönderi en fazla 2000 karakter olabilir."));
        vis = Api.Str(d, "visibility");
        if (Array.IndexOf(Visibilities, vis) < 0) vis = "Herkese açık";
        location = Api.Clean(Api.Str(d, "location"), 80);
        feeling = Api.Clean(Api.Str(d, "feeling"), 40);
    }

    /* ---------- gönderi ---------- */
    public static object CreatePost(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        List<string> media = MediaKeys(d);
        string text, vis, location, feeling;
        ReadPostFields(d, media.Count > 0, out text, out vis, out location, out feeling);
        string community = Api.Str(d, "community");
        bool announce = Api.Str(d, "kind") == "announcement";
        if (announce && community == AllCommunities)
        {
            if (!Teams.Can(conn, me, "announce")) throw new ApiException(403, Api.Err("Tüm topluluklara yalnızca site yöneticisi duyuru yapabilir."));
            vis = "Herkese açık";
        }
        else if (announce)
        {
            if (!Communities.ContainsKey(community)) throw new ApiException(400, Api.Err("Topluluk bulunamadı."));
            if (!Access.May(Teams.RolesOf(conn, me), community, "announce")) throw new ApiException(403, Api.Err("Yalnızca yetkilisi olduğun toplulukta duyuru yapabilirsin."));
        }
        else if (community.Length > 0)
        {
            if (!Communities.ContainsKey(community)) throw new ApiException(400, Api.Err("Topluluk bulunamadı."));
            if (!IsMember(conn, me, community)) throw new ApiException(403, Api.Err("Bu toplulukta paylaşım yapmak için önce üye olmalısın."));
            if (!Items.MembersPost(conn, community) && !Teams.RolesOf(conn, me).ContainsKey(community)) throw new ApiException(403, Api.Err("Bu toplulukta yalnızca yönetici ve moderatörler paylaşım yapabilir."));
        }
        else if (vis == "Topluluk üyeleri") vis = "Herkese açık";
        // Sponsor kendi sayfası adına paylaşır
        bool page = !announce && Api.Bool(d, "page");
        if (page && (community.Length > 0 || Items.PageOf(conn, me) == 0)) throw new ApiException(403, Api.Err("Sayfa adına paylaşım yapamazsın."));
        if (page) vis = "Herkese açık";

        PostFields p = new PostFields();
        p.Community = community; p.Visibility = vis; p.Text = text; p.Location = location; p.Feeling = feeling; p.Media = media; p.Kind = announce ? "announcement" : page ? "page" : "";
        int id;
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            id = InsertPost(conn, tx, me, p, "");
            tx.Commit();
        }
        return OnePost(conn, me, id);
    }

    public sealed class PostFields
    {
        public string Community, Visibility, Text, Location, Feeling, Kind; public List<string> Media;
    }

    // Yeni etkinliğin akıştaki gönderisi; yetki EventStore.Create'te denetlenir
    public static PostFields EventPost(Dictionary<string, object> d, string community, string title)
    {
        PostFields p = new PostFields();
        p.Community = community; p.Kind = "event"; p.Media = MediaKeys(d);
        ReadPostFields(d, true, out p.Text, out p.Visibility, out p.Location, out p.Feeling);
        p.Location = "";                                        // konum etkinliğin kendisinde gösterilir
        if (p.Text.Length == 0) p.Text = "Yeni etkinlik: " + title;
        return p;
    }

    public static int InsertPost(SqlConnection conn, SqlTransaction tx, int me, PostFields p, string eventId)
    {
        int id;
        Db.Lock(conn, tx, "uw-post:" + me);                     // saatlik sınır aynı anda gelen isteklerle aşılamaz
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Posts WHERE UserId = @me AND CreatedAt > DATEADD(HOUR, -1, SYSUTCDATETIME())", conn, tx))
        {
            cmd.Parameters.AddWithValue("@me", me);
            if (Convert.ToInt32(cmd.ExecuteScalar()) >= PostsPerHour) throw new ApiException(429, Api.Err("Bir saatte en fazla " + PostsPerHour + " gönderi paylaşabilirsin. Biraz sonra tekrar dene."));
        }
        using (SqlCommand cmd = new SqlCommand(
            "INSERT INTO dbo.Posts (UserId, Community, Visibility, Text, Location, Feeling, Media, Kind, EventId) OUTPUT INSERTED.Id VALUES (@me, @c, @v, @t, @l, @f, @m, @k, @e)", conn, tx))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = p.Community;
            cmd.Parameters.Add("@v", SqlDbType.NVarChar, 20).Value = p.Visibility;
            cmd.Parameters.Add("@t", SqlDbType.NVarChar, 2000).Value = p.Text;
            cmd.Parameters.Add("@l", SqlDbType.NVarChar, 80).Value = p.Location;
            cmd.Parameters.Add("@f", SqlDbType.NVarChar, 40).Value = p.Feeling;
            cmd.Parameters.Add("@m", SqlDbType.NVarChar, 1000).Value = string.Join("|", p.Media);
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 20).Value = p.Kind;
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = eventId;
            id = Convert.ToInt32(cmd.ExecuteScalar());
        }
        // Fotoğraflar bu kullanıcının yüklediği ve hiçbir gönderide kullanılmamış dosyalar olmalı; değilse gönderi de geri alınır
        foreach (string k in p.Media)
            if (!Uploads.Attach(conn, tx, me, k, id)) throw new ApiException(400, Api.Err("Fotoğraf bulunamadı; yeniden eklemeyi dene."));
        return id;
    }

    public static object EditPost(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = PostId(d);
        // Düzenlemede fotoğraf yalnızca çıkarılabilir; yeni fotoğraf yeni gönderiyle paylaşılır
        int owner; string where;
        bool page = EditsPage(conn, me, id);
        List<string> current = new List<string>(SplitMedia(MediaOf(conn, me, id, page, out owner, out where)));
        List<string> media = MediaKeys(d);
        foreach (string k in media) if (!current.Contains(k)) throw new ApiException(400, Api.Err("Düzenlerken yeni fotoğraf eklenemez; yeni gönderi paylaş."));
        string text, vis, location, feeling;
        ReadPostFields(d, media.Count > 0, out text, out vis, out location, out feeling);
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.Posts SET Media = @m, Text = @t, Visibility = CASE WHEN Community = '*' THEN N'Herkese açık' WHEN Community = '' AND @v = N'Topluluk üyeleri' THEN N'Herkese açık' ELSE @v END, " +
            "Location = @l, Feeling = @f, EditedAt = SYSUTCDATETIME() WHERE Id = @id AND UserId = @o", conn))
        {
            cmd.Parameters.Add("@m", SqlDbType.NVarChar, 1000).Value = string.Join("|", media);
            cmd.Parameters.Add("@t", SqlDbType.NVarChar, 2000).Value = text;
            cmd.Parameters.Add("@v", SqlDbType.NVarChar, 20).Value = vis;
            cmd.Parameters.Add("@l", SqlDbType.NVarChar, 80).Value = location;
            cmd.Parameters.Add("@f", SqlDbType.NVarChar, 40).Value = feeling;
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.AddWithValue("@o", owner);
            if (cmd.ExecuteNonQuery() == 0) throw new ApiException(403, Api.Err("Yalnızca kendi gönderini düzenleyebilirsin."));
        }
        foreach (string k in current) if (!media.Contains(k)) Uploads.Remove(conn, k);
        Uploads.Sweep();
        if (owner != me && page)
        {
            Items.Log(conn, me, "", People.NameOf(conn, owner) + " sayfasının paylaşımı görevlendirdiği kişi tarafından düzenlendi");
            People.Notice(conn, owner, "sponsor", "sayfanın bir paylaşımını düzenledi.", "#/akis", me, "");
        }
        else if (owner != me)
        {
            Items.Log(conn, me, where, People.NameOf(conn, owner) + " kişisinin gönderisi site yönetimi tarafından düzenlendi");
            People.Notice(conn, owner, "community", "Site yönetimi bir gönderini düzenledi.", "#/akis", 0, "");
            if (!CanSee(conn, me, id)) return Ok();
        }
        return OnePost(conn, me, id);
    }

    // Sponsorun sayfa paylaşımı ve sponsor bu kişiye düzenleme izni vermiş
    private static bool EditsPage(SqlConnection conn, int me, int id)
    {
        int owner;
        using (SqlCommand cmd = new SqlCommand("SELECT UserId FROM dbo.Posts WHERE Id = @id AND Kind = 'page' AND UserId <> @me", conn))
        {
            cmd.Parameters.AddWithValue("@id", id); cmd.Parameters.AddWithValue("@me", me);
            object v = cmd.ExecuteScalar();
            if (v == null) return false;
            owner = (int)v;
        }
        return Items.PageEditor(conn, me, owner);
    }

    public static object DeletePost(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = PostId(d);
        RemovePost(conn, me, id, false);
        return Ok();
    }

    // Gönderiyi fotoğraflarıyla siler: yazarı ya da içerik yetkilisi. any: şikâyet kararı, yetkisi çağıran yerde denetlenmiştir
    public static void RemovePost(SqlConnection conn, int me, int id, bool any)
    {
        int owner; string where;
        string[] media = SplitMedia(MediaOf(conn, me, id, any, out owner, out where));
        using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.Posts WHERE Id = @id AND UserId = @o", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.AddWithValue("@o", owner);
            if (cmd.ExecuteNonQuery() == 0) throw new ApiException(404, Api.Err("Gönderi bulunamadı; silinmiş olabilir."));
        }
        foreach (string k in media) Uploads.Remove(conn, k);
        Uploads.Sweep();
        if (owner == me) return;
        Items.Log(conn, me, where, People.NameOf(conn, owner) + " kişisinin gönderisi site yönetimi tarafından silindi");
        People.Notice(conn, owner, "community", "Site yönetimi bir gönderini kaldırdı.", "#/sss", 0, "");
    }

    // Kendi gönderisinin fotoğraf listesi; başkasınınkine site yöneticisi, bir de görebildiği gönderilerde içerik yetkilisi dokunabilir; diğerlerine 403
    private static string MediaOf(SqlConnection conn, int me, int id, bool any, out int owner, out string community)
    {
        bool admin = any || Teams.IsAdminUser(conn, me) || (Teams.Can(conn, me, "content") && CanSee(conn, me, id));
        using (SqlCommand cmd = new SqlCommand("SELECT Media, UserId, Community FROM dbo.Posts WHERE Id = @id AND (UserId = @me OR @admin = 1)", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@admin", SqlDbType.Bit).Value = admin;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                if (!rd.Read()) throw admin ? new ApiException(404, Api.Err("Gönderi bulunamadı; silinmiş olabilir.")) : new ApiException(403, Api.Err("Yalnızca kendi gönderini değiştirebilirsin."));
                owner = rd.GetInt32(1);
                community = Communities.ContainsKey(rd.GetString(2)) ? rd.GetString(2) : "";
                return rd.GetString(0);
            }
        }
    }

    /* ---------- fotoğraf yükleme izni ---------- */
    public static object UploadUrl(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        if (!R2.Configured) throw new ApiException(503, Api.Err("Fotoğraf yükleme henüz ayarlanmadı."));
        string type = Api.Str(d, "type");
        string ext;
        if (!PhotoTypes.TryGetValue(type, out ext)) throw new ApiException(400, Api.Err("Yalnızca JPG, PNG, WebP, GIF ya da PDF yüklenebilir."));
        long size;
        if (!long.TryParse(Api.Str(d, "size"), out size) || size <= 0) throw new ApiException(400, Api.Err("Geçersiz dosya."));
        if (size > MaxPhotoBytes) throw new ApiException(413, Api.Err("Fotoğraf 15 MB sınırını aşıyor."));
        if (ext == "pdf" && size > 1536 * 1024) throw new ApiException(413, Api.Err("PDF 1,5 MB sınırını aşıyor."));
        string key = Uploads.Reserve(conn, me, ext, size);
        Uploads.Sweep();
        Dictionary<string, object> r = Ok();
        r["key"] = key;
        r["url"] = R2.PresignPut(key, type, size);
        r["src"] = R2.PublicUrl(key);
        return r;
    }

    public static bool CanSee(SqlConnection conn, int me, int id)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Posts p WHERE p.Id = @id AND (" + VisibleSql + ")", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.AddWithValue("@me", me);
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }
    }

    public static object Like(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = PostId(d);
        bool like = Api.Bool(d, "like");
        // Yalnızca görebildiği gönderi beğenilebilir
        if (!CanSee(conn, me, id)) throw new ApiException(404, Api.Err("Gönderi bulunamadı."));
        using (SqlCommand cmd = new SqlCommand(like
            ? "IF NOT EXISTS (SELECT 1 FROM dbo.PostLikes WHERE PostId = @id AND UserId = @me) INSERT INTO dbo.PostLikes (PostId, UserId) VALUES (@id, @me)"
            : "DELETE FROM dbo.PostLikes WHERE PostId = @id AND UserId = @me", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.AddWithValue("@me", me);
            try { cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }   // aynı anda iki istek: zaten beğenilmiş
        }
        if (like)
            using (SqlCommand cmd = new SqlCommand("SELECT UserId FROM dbo.Posts WHERE Id = @id", conn))
            {
                cmd.Parameters.AddWithValue("@id", id);
                object owner = cmd.ExecuteScalar();
                if (owner != null) People.NoticeOnce(conn, (int)owner, "like", "gönderini beğendi", "#/profil?g=" + id, me);
            }
        return OnePost(conn, me, id);
    }

    /* ---------- topluluk üyeliği ---------- */
    public static string CommunityOf(Dictionary<string, object> d)
    {
        string c = Api.Str(d, "community");
        if (!Communities.ContainsKey(c)) throw new ApiException(400, Api.Err("Topluluk bulunamadı."));
        return c;
    }

    private static object MembershipResult(SqlConnection conn, int me, string c)
    {
        Dictionary<string, object> r = Ok();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT (SELECT COUNT(*) FROM dbo.Memberships WHERE Community = @c AND Status = 'member'), " +
            "(SELECT Status FROM dbo.Memberships WHERE Community = @c AND UserId = @me)", conn))
        {
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                rd.Read();
                r["count"] = rd.GetInt32(0);
                r["status"] = rd.IsDBNull(1) ? "" : rd.GetString(1);
            }
        }
        r["community"] = c;
        return r;
    }

    public static object Join(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string c = CommunityOf(d);
        string status = Communities[c] ? "member" : "pending";
        using (SqlCommand cmd = new SqlCommand(
            "IF NOT EXISTS (SELECT 1 FROM dbo.Memberships WHERE UserId = @me AND Community = @c) " +
            "INSERT INTO dbo.Memberships (UserId, Community, Status) VALUES (@me, @c, @s)", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            cmd.Parameters.Add("@s", SqlDbType.VarChar, 10).Value = status;
            int n = 0;
            try { n = cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }
            if (n > 0 && status == "pending") People.NoticeTeam(conn, c, true, "request", "üyelik başvurusu yaptı", "#/yonetim?tab=uyelik", me);
        }
        return MembershipResult(conn, me, c);
    }

    // Ayrılma ya da bekleyen isteği geri çekme. "pending" gelirse yalnızca bekleyen istek silinir:
    // istek o arada onaylandıysa kişi topluluktan çıkmış olmaz.
    public static object Leave(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string c = CommunityOf(d);
        using (SqlCommand cmd = new SqlCommand(
            (Api.Bool(d, "pending")
                ? "DELETE FROM dbo.Memberships WHERE UserId = @me AND Community = @c AND Status = 'pending'; "
                : "DELETE FROM dbo.Memberships WHERE UserId = @me AND Community = @c; DELETE FROM dbo.CommunityRoles WHERE UserId = @me AND Community = @c AND Role <> 'advisor'; ") +
            // Yetkililere giden "başvuru yaptı" bildirimi de kalkar
            "IF NOT EXISTS (SELECT 1 FROM dbo.Memberships WHERE UserId = @me AND Community = @c) DELETE FROM dbo.Notices WHERE WhoId = @me AND Community = @c AND Kind = 'request'", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            cmd.ExecuteNonQuery();
        }
        return MembershipResult(conn, me, c);
    }

    /* ---------- etkinlik katılımı ----------
       going: kayıt isteği (kontenjanlı etkinlikte "pending", yetkili onaylayınca "going")
       interested: ilgileniyorum · boş: kaydı / ilgiyi geri çek. Reddedilen kayıt yeniden istenemez. */
    public static string EventOf(Dictionary<string, object> d)
    {
        string ev = Api.Str(d, "event");
        if (!Events.ContainsKey(ev) && EventStore.IdOf(ev) == 0) throw new ApiException(400, Api.Err("Etkinlik bulunamadı."));
        return ev;
    }

    private static string RsvpOf(SqlConnection conn, int me, string ev)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT Status FROM dbo.EventRsvps WHERE UserId = @me AND EventId = @e", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
            object v = cmd.ExecuteScalar();
            return v == null ? "" : (string)v;
        }
    }

    public static int GoingCount(SqlConnection conn, string ev)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.EventRsvps WHERE EventId = @e AND Status = 'going'", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
            return Convert.ToInt32(cmd.ExecuteScalar());
        }
    }

    public static object Rsvp(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string ev = EventOf(d);
        EventInfo info = EventStore.Get(conn, ev);
        string status = Api.Str(d, "status");
        if (status != "going" && status != "interested") status = "";
        if (status == "going" && info.Start.HasValue && info.Start.Value < DateTime.UtcNow) throw new ApiException(409, Api.Err("Etkinlik başladı; kayıtlar kapandı."));
        string cur = RsvpOf(conn, me, ev);
        const string Rejected = "Bu etkinlik için kaydın onaylanmadı.";
        if (cur == "rejected") throw new ApiException(409, Api.Err(Rejected));
        // Aynı kural yazma sorgularında da var: okuma ile yazma arasında gelen ret kararı silinemez

        string sql;
        string answers = "";
        string next = status;
        if (status == "going")
        {
            Dictionary<string, string> roles = Teams.RolesOf(conn, me);
            bool staff = false, member = false;
            foreach (string c in info.Communities) { if (roles.ContainsKey(c)) staff = true; if (IsMember(conn, me, c)) member = true; }
            if (info.MembersOnly && !member && !staff) throw new ApiException(403, Api.Err("Bu etkinlik yalnızca düzenleyen toplulukların üyelerine açık."));
            answers = Teams.ReadAnswers(d);
            if (cur == "going" || cur == "pending")
            {
                next = cur;
                sql = "UPDATE dbo.EventRsvps SET Answers = @a WHERE UserId = @me AND EventId = @e AND Status IN ('pending', 'going')";
            }
            else
            {
                if (info.Capacity > 0 && GoingCount(conn, ev) >= info.Capacity) throw new ApiException(409, Api.Err("Kontenjan dolu."));
                next = info.Capacity > 0 ? "pending" : "going";
                sql = "MERGE dbo.EventRsvps WITH (HOLDLOCK) AS t USING (SELECT @me AS UserId, @e AS EventId) AS s ON t.UserId = s.UserId AND t.EventId = s.EventId " +
                      "WHEN MATCHED AND t.Status = 'interested' THEN UPDATE SET Status = @s, Answers = @a, CreatedAt = SYSUTCDATETIME(), DecidedAt = NULL " +
                      "WHEN NOT MATCHED THEN INSERT (UserId, EventId, Status, Answers) VALUES (@me, @e, @s, @a);";
            }
        }
        else if (status == "interested")
        {
            if (cur == "going" || cur == "pending") throw new ApiException(409, Api.Err("Bu etkinliğe zaten kaydın var."));
            sql = "MERGE dbo.EventRsvps WITH (HOLDLOCK) AS t USING (SELECT @me AS UserId, @e AS EventId) AS s ON t.UserId = s.UserId AND t.EventId = s.EventId " +
                  "WHEN MATCHED AND t.Status = 'interested' THEN UPDATE SET Status = @s, Answers = @a WHEN NOT MATCHED THEN INSERT (UserId, EventId, Status, Answers) VALUES (@me, @e, @s, @a);";
        }
        else sql = "DELETE FROM dbo.EventRsvps WHERE UserId = @me AND EventId = @e AND Status <> 'rejected'";

        using (SqlCommand cmd = new SqlCommand(sql, conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
            cmd.Parameters.Add("@s", SqlDbType.VarChar, 10).Value = next;
            cmd.Parameters.Add("@a", SqlDbType.NVarChar, 4000).Value = answers;
            int changed = 0;
            try { changed = cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }
            if (changed == 0)
            {
                string now = RsvpOf(conn, me, ev);
                if (now == "rejected") throw new ApiException(409, Api.Err(Rejected));
                if (now != next) throw new ApiException(409, Api.Err("Kaydın az önce değişti. Sayfayı yenileyip tekrar dene."));
            }
        }
        Dictionary<string, object> r = Ok();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT SUM(CASE WHEN Status = 'going' THEN 1 ELSE 0 END), SUM(CASE WHEN Status = 'interested' THEN 1 ELSE 0 END) FROM dbo.EventRsvps WHERE EventId = @e", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                rd.Read();
                r["going"] = rd.IsDBNull(0) ? 0 : rd.GetInt32(0);
                r["interested"] = rd.IsDBNull(1) ? 0 : rd.GetInt32(1);
            }
        }
        r["event"] = ev; r["mine"] = next; r["answers"] = Teams.ParseAnswers(answers);
        return r;
    }
}
