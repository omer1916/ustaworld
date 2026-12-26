// Ustaworld · kişiler: takip, engelleme, üye listesi, profil (biyografi, fotoğraf, belgeler), tercihler ve bildirimler
// Telefon, öğrenci numarası ve belgeler yalnızca kişinin seçtiği görünürlüğe göre, tek tek profil açılınca gönderilir.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Configuration;
using System.Data;
using System.Data.SqlClient;
using System.Text;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class People
{
    private const int PageSize = 30;
    private const int NoticeSize = 60;
    private static readonly string[] NoticeKinds = { "like", "community", "event", "request", "sponsor" };
    private static readonly Regex RxPost = new Regex(@"\As[0-9]{1,9}\z");

    // Kişiye bağlı, yabancı anahtarı olmayan kayıtların temizliği (hesap silinirken). v: SQL değişkeninin adı.
    // Topluluğa ait kayıtlar (ihtiyaç, etiket, eğitim, dergi, topluluk ayarı, denetim) toplulukta kalır.
    public static string WipeSql(string v)
    {
        string own = "SELECT Id FROM dbo.Items WHERE OwnerId = " + v + " AND Kind = 'project'";
        return "DELETE FROM dbo.Messages WHERE UserId = " + v + " OR Conv LIKE 'u:' + CAST(" + v + " AS VARCHAR(10)) + ':%' OR Conv LIKE 'u:%:' + CAST(" + v + " AS VARCHAR(10)) " +
            "OR Conv IN (SELECT 'p:' + CAST(x.Id AS VARCHAR(10)) FROM (" + own + ") x); " +
            "DELETE FROM dbo.ConvReads WHERE UserId = " + v + " OR Conv LIKE 'u:' + CAST(" + v + " AS VARCHAR(10)) + ':%' OR Conv LIKE 'u:%:' + CAST(" + v + " AS VARCHAR(10)); " +
            "DELETE FROM dbo.ItemLinks WHERE UserId = " + v + "; " +
            "DELETE FROM dbo.Items WHERE OwnerId = " + v + " AND Kind IN ('listing', 'ad', 'promo', 'page', 'project', 'doc', 'report', 'feedback', 'rating'); " +
            "DELETE FROM dbo.Items WHERE Kind = 'pledge' AND OwnerId = " + v + " AND Status <> 'approved'; " +
            "DELETE FROM dbo.Follows WHERE UserId = " + v + " OR TargetId = " + v + "; DELETE FROM dbo.Blocks WHERE UserId = " + v + " OR TargetId = " + v + "; " +
            "DELETE FROM dbo.Notices WHERE UserId = " + v + " OR WhoId = " + v + "; DELETE FROM dbo.Prefs WHERE UserId = " + v + "; ";
    }

    private static int Run(SqlConnection conn, string sql, int me, int user)
    {
        using (SqlCommand cmd = new SqlCommand(sql, conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.AddWithValue("@u", user);
            try { return cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; return 0; }       // aynı anda gelen iki istek
        }
    }

    public static Dictionary<string, object> Ok()
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["ok"] = true;
        return d;
    }

    public static string NameOf(SqlConnection conn, int id)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT Name FROM dbo.Users WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            return (cmd.ExecuteScalar() as string) ?? "Üye";
        }
    }

    /* ---------- bildirim ----------
       Metin düz yazıdır; tarayıcı başına kişinin (who) ya da topluluğun adını ekler ve kaçışlar. */
    public static void Notice(SqlConnection conn, int user, string kind, string text, string link, int who, string community)
    {
        if (user <= 0 || user == who) return;
        using (SqlCommand cmd = new SqlCommand(
            "INSERT INTO dbo.Notices (UserId, Kind, Text, Link, WhoId, Community) SELECT @u, @k, @t, @l, @w, @c WHERE EXISTS (SELECT 1 FROM dbo.Users WHERE Id = @u)", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 12).Value = kind;
            cmd.Parameters.Add("@t", SqlDbType.NVarChar, 400).Value = text.Length > 400 ? text.Substring(0, 400) : text;
            cmd.Parameters.Add("@l", SqlDbType.VarChar, 120).Value = link;
            cmd.Parameters.AddWithValue("@w", who);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = community ?? "";
            cmd.ExecuteNonQuery();
        }
    }

    // Aynı kişiden aynı konuda ikinci bildirim gitmez (beğen / vazgeç / yeniden beğen)
    public static void NoticeOnce(SqlConnection conn, int user, string kind, string text, string link, int who)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Notices WHERE UserId = @u AND WhoId = @w AND Link = @l AND Kind = @k", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.AddWithValue("@w", who);
            cmd.Parameters.Add("@l", SqlDbType.VarChar, 120).Value = link;
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 12).Value = kind;
            if (Convert.ToInt32(cmd.ExecuteScalar()) > 0) return;
        }
        Notice(conn, user, kind, text, link, who, "");
    }

    // Topluluğun yetkililerine; leadOnly ise yalnızca lider ve danışmana
    public static void NoticeTeam(SqlConnection conn, string community, bool leadOnly, string kind, string text, string link, int who)
    {
        List<int> to = new List<int>();
        using (SqlCommand cmd = new SqlCommand("SELECT UserId FROM dbo.CommunityRoles WHERE Community = @c" + (leadOnly ? " AND Role IN ('leader', 'advisor')" : ""), conn))
        {
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = community;
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) to.Add(rd.GetInt32(0));
        }
        foreach (int u in to) Notice(conn, u, kind, text, link, who, community);
    }

    public static void NoticeAdmins(SqlConnection conn, string kind, string text, string link, int who)
    {
        foreach (string part in (ConfigurationManager.AppSettings["SiteAdmins"] ?? "").Split(';'))
        {
            if (part.Trim().Length == 0) continue;
            int id;
            using (SqlCommand cmd = new SqlCommand("SELECT Id FROM dbo.Users WHERE Email = @e AND EmailVerified = 1", conn))
            {
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = part.Trim();
                object v = cmd.ExecuteScalar();
                id = v == null ? 0 : (int)v;
            }
            Notice(conn, id, kind, text, link, who, "");
        }
    }

    public static List<object> Notices(SqlConnection conn, int me, HashSet<int> ids)
    {
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT TOP (" + NoticeSize + ") Id, Kind, Text, Link, WhoId, Community, CreatedAt, ReadAt FROM dbo.Notices WHERE UserId = @me ORDER BY Id DESC", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Dictionary<string, object> n = new Dictionary<string, object>();
                    n["id"] = rd.GetInt64(0); n["kind"] = rd.GetString(1); n["text"] = rd.GetString(2); n["link"] = rd.GetString(3); n["who"] = rd.GetInt32(4);
                    n["community"] = rd.GetString(5); n["ts"] = Api.Ms(rd.GetDateTime(6)); n["read"] = !rd.IsDBNull(7);
                    if (rd.GetInt32(4) > 0) ids.Add(rd.GetInt32(4));
                    list.Add(n);
                }
        }
        return list;
    }

    public static object NoticesRead(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        long id;
        if (!long.TryParse(Api.Str(d, "id"), out id)) id = 0;        // 0: hepsi
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Notices SET ReadAt = SYSUTCDATETIME() WHERE UserId = @me AND ReadAt IS NULL AND (@id = 0 OR Id = @id)", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.AddWithValue("@id", id);
            cmd.ExecuteNonQuery();
        }
        return Ok();
    }

    // Site yöneticilerinin hesapları listede, aramada ve önerilerde yalnızca yöneticilere çıkar.
    // Dönen değer NOT IN (...) içine yazılan, yalnızca sayılardan oluşan bir listedir.
    private static string HiddenFrom(SqlConnection conn, int me)
    {
        List<string> ids = new List<string>(); ids.Add("0");
        foreach (string part in (ConfigurationManager.AppSettings["SiteAdmins"] ?? "").Split(';'))
        {
            if (part.Trim().Length == 0) continue;
            using (SqlCommand cmd = new SqlCommand("SELECT Id FROM dbo.Users WHERE Email = @e AND EmailVerified = 1", conn))
            {
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = part.Trim();
                object v = cmd.ExecuteScalar();
                if (v == null) continue;
                if ((int)v == me) return "0";
                ids.Add(((int)v).ToString(System.Globalization.CultureInfo.InvariantCulture));
            }
        }
        return string.Join(",", ids);
    }

    /* ---------- state yanıtına eklenenler ---------- */
    private static List<int> Ints(SqlConnection conn, string sql, int me)
    {
        List<int> l = new List<int>();
        using (SqlCommand cmd = new SqlCommand(sql, conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) l.Add(rd.GetInt32(0));
        }
        return l;
    }

    public static void AddTo(Dictionary<string, object> r, SqlConnection conn, int me, HashSet<int> ids)
    {
        List<int> following = Ints(conn, "SELECT TOP 1000 TargetId FROM dbo.Follows WHERE UserId = @me ORDER BY CreatedAt DESC", me);
        List<int> followers = Ints(conn, "SELECT TOP 1000 UserId FROM dbo.Follows WHERE TargetId = @me ORDER BY CreatedAt DESC", me);
        List<int> blocked = Ints(conn, "SELECT TargetId FROM dbo.Blocks WHERE UserId = @me", me);
        r["following"] = following; r["followers"] = followers; r["blocked"] = blocked;
        ids.UnionWith(following); ids.UnionWith(followers); ids.UnionWith(blocked);
        // Öneri: aynı topluluklardan, takip etmediğin birkaç kişi
        List<object> suggest = new List<object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT TOP 8 x.UserId, COUNT(*) FROM (SELECT TOP 2000 b.UserId FROM dbo.Memberships a JOIN dbo.Memberships b ON b.Community = a.Community AND b.UserId <> @me AND b.Status = 'member' " +
            "WHERE a.UserId = @me AND a.Status = 'member') x WHERE NOT EXISTS (SELECT 1 FROM dbo.Follows f WHERE f.UserId = @me AND f.TargetId = x.UserId) " +
            "AND NOT EXISTS (SELECT 1 FROM dbo.Blocks k WHERE (k.UserId = @me AND k.TargetId = x.UserId) OR (k.UserId = x.UserId AND k.TargetId = @me)) AND x.UserId NOT IN (" + HiddenFrom(conn, me) + ") GROUP BY x.UserId ORDER BY COUNT(*) DESC, NEWID()", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Dictionary<string, object> s = new Dictionary<string, object>();
                    s["id"] = rd.GetInt32(0); s["shared"] = rd.GetInt32(1);
                    ids.Add(rd.GetInt32(0)); suggest.Add(s);
                }
        }
        r["suggestions"] = suggest;
        r["notices"] = Notices(conn, me, ids);
        foreach (object team in ((Dictionary<string, object>)r["teams"]).Values)
            foreach (object p in (List<object>)team) ids.Add((int)((Dictionary<string, object>)p)["id"]);

        // Eğitim verebilecek hocalar (e-postası doğrulanmış personel)
        List<object> academics = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT TOP 200 u.Id, u.Name, u.Dept, u.Email FROM dbo.Users u WHERE u.EduKind = 'personel' AND (u.EmailVerified = 1 OR u.Id = @me) ORDER BY u.Name", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    if (rd.GetInt32(0) != me && Teams.IsSiteAdmin(rd.GetString(3))) continue;
                    Dictionary<string, object> a = new Dictionary<string, object>();
                    a["id"] = rd.GetInt32(0); a["name"] = rd.GetString(1); a["dept"] = rd.GetString(2);
                    academics.Add(a);
                }
        }
        r["academics"] = academics;

        Dictionary<string, object> prefs = new Dictionary<string, object>();
        prefs["bio"] = ""; prefs["photo"] = ""; prefs["cover"] = ""; prefs["vis"] = "staff"; prefs["data"] = null;
        using (SqlCommand cmd = new SqlCommand("SELECT Bio, Photo, Cover, Vis, Data FROM dbo.Prefs WHERE UserId = @me", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                if (rd.Read())
                {
                    prefs["bio"] = rd.GetString(0); prefs["photo"] = Src(rd.GetString(1)); prefs["cover"] = Src(rd.GetString(2)); prefs["vis"] = rd.GetString(3);
                    prefs["data"] = rd.GetString(4).Length == 0 ? null : Teams.ParseAnswers(rd.GetString(4));
                }
        }
        r["prefs"] = prefs;
        r["people"] = Cards(conn, ids);
    }

    public static string Src(string key) { return Uploads.IsFile(key) ? R2.PublicUrl(key) : ""; }

    private const string CardSql = "SELECT u.Id, u.Username, u.Name, u.Dept, u.City, ISNULL(p.Photo, ''), " +
        "(SELECT COUNT(*) FROM dbo.Follows f WHERE f.TargetId = u.Id), (SELECT COUNT(*) FROM dbo.Follows f WHERE f.UserId = u.Id) FROM dbo.Users u LEFT JOIN dbo.Prefs p ON p.UserId = u.Id ";

    private static Dictionary<string, object> Card(SqlDataReader rd)
    {
        Dictionary<string, object> u = new Dictionary<string, object>();
        u["id"] = rd.GetInt32(0); u["username"] = rd.GetString(1); u["name"] = rd.GetString(2); u["dept"] = rd.GetString(3); u["city"] = rd.GetString(4);
        u["photo"] = Src(rd.GetString(5)); u["followers"] = rd.GetInt32(6); u["following"] = rd.GetInt32(7);
        return u;
    }

    // Yanıtta adı geçen kişilerin kartları
    public static List<object> Cards(SqlConnection conn, HashSet<int> ids)
    {
        List<object> list = new List<object>();
        List<int> all = new List<int>(ids);
        for (int i = 0; i < all.Count && i < 4000; i += 500)
        {
            List<string> part = new List<string>();
            for (int k = i; k < all.Count && k < i + 500; k++) part.Add(all[k].ToString(System.Globalization.CultureInfo.InvariantCulture));
            using (SqlCommand cmd = new SqlCommand(CardSql + "WHERE u.Id IN (" + string.Join(",", part) + ")", conn))
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) list.Add(Card(rd));
        }
        return list;
    }

    /* ---------- üye listesi ve arama ---------- */
    public static object Search(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("people:" + me, 60, 60);
        string q = Api.Clean(Api.Str(d, "q"), 60);
        int page;
        if (!int.TryParse(Api.Str(d, "page"), out page) || page < 0 || page > 1000) page = 0;
        string where = "u.EduKind <> 'sponsor'" + (Mail.Configured ? " AND u.EmailVerified = 1" : "") +
            " AND (@all = 1 OR u.Name LIKE @q OR u.Username LIKE @q OR u.City LIKE @q OR u.Dept LIKE @q) AND NOT EXISTS (SELECT 1 FROM dbo.Blocks k WHERE k.UserId = u.Id AND k.TargetId = @me) AND u.Id NOT IN (" + HiddenFrom(conn, me) + ")";
        Dictionary<string, object> r = Ok();
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Users u WHERE " + where + "; " + CardSql +
            "WHERE u.Id IN (SELECT x.Id FROM (SELECT u.Id, ROW_NUMBER() OVER (ORDER BY u.Name, u.Id) AS N FROM dbo.Users u WHERE " + where + ") x WHERE x.N > @from AND x.N <= @from + " + PageSize + ") ORDER BY u.Name, u.Id", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@all", SqlDbType.Bit).Value = q.Length == 0;
            cmd.Parameters.Add("@q", SqlDbType.NVarChar, 200).Value = "%" + q.Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]") + "%";
            cmd.Parameters.Add("@from", SqlDbType.Int).Value = page * PageSize;
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                rd.Read(); r["total"] = rd.GetInt32(0); rd.NextResult();
                while (rd.Read()) list.Add(Card(rd));
            }
        }
        r["people"] = list; r["page"] = page; r["size"] = PageSize;
        return r;
    }

    private static int Scalar(SqlConnection conn, string sql, int me, int user)
    {
        using (SqlCommand cmd = new SqlCommand(sql, conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.AddWithValue("@u", user);
            object v = cmd.ExecuteScalar();
            return v == null || v is DBNull ? 0 : Convert.ToInt32(v);
        }
    }

    public static bool Blocked(SqlConnection conn, int a, int b)
    {
        return Scalar(conn, "SELECT COUNT(*) FROM dbo.Blocks WHERE (UserId = @me AND TargetId = @u) OR (UserId = @u AND TargetId = @me)", a, b) > 0;
    }

    // Kişisel bilgileri görebilir mi. staff: üyesi olduğu toplulukların yetkilileri · members: onlar ve ortak topluluktakiler · all: herkes
    private static bool MaySee(SqlConnection conn, int me, int user, string vis)
    {
        if (me == user || vis == "all" || Teams.IsAdminUser(conn, me)) return true;
        Dictionary<string, string> roles = Teams.RolesOf(conn, me);
        foreach (string c in roles.Keys) if (Social.IsMember(conn, user, c)) return true;
        return vis == "members" && Scalar(conn, "SELECT COUNT(*) FROM dbo.Memberships a JOIN dbo.Memberships b ON b.Community = a.Community WHERE a.UserId = @me AND b.UserId = @u AND a.Status = 'member' AND b.Status = 'member'", me, user) > 0;
    }

    // Tek kişinin profili
    public static object One(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("person:" + me, 90, 60);
        int id = Teams.UserOf(d);
        HashSet<int> one = new HashSet<int>(); one.Add(id);
        List<object> cards = Cards(conn, one);
        if (cards.Count == 0 || Scalar(conn, "SELECT COUNT(*) FROM dbo.Blocks WHERE UserId = @u AND TargetId = @me", me, id) > 0) throw new ApiException(404, Api.Err("Kişi bulunamadı."));
        Dictionary<string, object> u = (Dictionary<string, object>)cards[0];
        string vis = "staff";
        u["bio"] = ""; u["cover"] = "";
        using (SqlCommand cmd = new SqlCommand("SELECT Bio, Cover, Vis FROM dbo.Prefs WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", id);
            using (SqlDataReader rd = cmd.ExecuteReader()) if (rd.Read()) { u["bio"] = rd.GetString(0); u["cover"] = Src(rd.GetString(1)); vis = rd.GetString(2); }
        }
        // İlanına başvuran kişi belgelerini ilan sahibiyle paylaşmış olur
        bool applied = me != id && Items.AppliedTo(conn, me, id);
        bool may = MaySee(conn, me, id, vis);
        u["open"] = may;
        Accounts.User acc = Accounts.ById(conn, id);
        u["joined"] = acc.CreatedAt.HasValue ? acc.CreatedAt.Value.Year : 0;
        u["grad"] = acc.Grad; u["gradYear"] = acc.GradYear;
        if (may)
        {
            u["studentNo"] = acc.StudentNo; u["phone"] = acc.Phone;
            List<object> evs = new List<object>();
            using (SqlCommand cmd = new SqlCommand("SELECT TOP 200 EventId FROM dbo.EventRsvps WHERE UserId = @u AND Status = 'going'", conn))
            {
                cmd.Parameters.AddWithValue("@u", id);
                using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) evs.Add(rd.GetString(0));
            }
            u["events"] = evs;
            u["trainings"] = Ints(conn, "SELECT TOP 200 l.ItemId FROM dbo.ItemLinks l WHERE l.UserId = @me AND l.Kind = 'enroll'", id);
        }
        if (may || applied) u["docs"] = Items.DocsOf(conn, id);
        u["tags"] = Ints(conn, "SELECT TOP 50 l.ItemId FROM dbo.ItemLinks l JOIN dbo.Items i ON i.Id = l.ItemId WHERE l.UserId = @me AND l.Kind = 'member' AND i.Kind = 'tag'", id);
        Dictionary<string, object> r = Ok();
        r["person"] = u;
        return r;
    }

    /* ---------- takip ve engelleme ---------- */
    private static int Target(SqlConnection conn, Dictionary<string, object> d, int me)
    {
        int id = Teams.UserOf(d);
        if (id == me) throw new ApiException(400, Api.Err("Bu işlemi kendin için yapamazsın."));
        if (Scalar(conn, "SELECT COUNT(*) FROM dbo.Users WHERE Id = @u", me, id) == 0) throw new ApiException(404, Api.Err("Kişi bulunamadı."));
        return id;
    }

    public static object Follow(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = Target(conn, d, me);
        if (Api.Bool(d, "on"))
        {
            Guard.Limit("follow:" + me, 60, 3600);
            if (Blocked(conn, me, id)) throw new ApiException(403, Api.Err("Bu kişiyi takip edemezsin."));
            if (Scalar(conn, "SELECT COUNT(*) FROM dbo.Follows WHERE UserId = @me", me, id) >= 1000) throw new ApiException(409, Api.Err("En fazla 1000 kişiyi takip edebilirsin."));
            if (Run(conn, "IF NOT EXISTS (SELECT 1 FROM dbo.Follows WHERE UserId = @me AND TargetId = @u) INSERT INTO dbo.Follows (UserId, TargetId) VALUES (@me, @u)", me, id) > 0)
                NoticeOnce(conn, id, "community", "seni takip etmeye başladı", "#/kisi/x" + me, me);
        }
        else Run(conn, "DELETE FROM dbo.Follows WHERE UserId = @me AND TargetId = @u", me, id);
        return Social.State(ctx, conn);
    }

    public static object FollowerRemove(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Run(conn, "DELETE FROM dbo.Follows WHERE UserId = @u AND TargetId = @me", me, Target(conn, d, me));
        return Social.State(ctx, conn);
    }

    public static object Block(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = Target(conn, d, me);
        if (Api.Bool(d, "on"))
        {
            if (Scalar(conn, "SELECT COUNT(*) FROM dbo.Blocks WHERE UserId = @me", me, id) >= 500) throw new ApiException(409, Api.Err("En fazla 500 kişiyi engelleyebilirsin."));
            Run(conn, "IF NOT EXISTS (SELECT 1 FROM dbo.Blocks WHERE UserId = @me AND TargetId = @u) INSERT INTO dbo.Blocks (UserId, TargetId) VALUES (@me, @u); " +
                "DELETE FROM dbo.Follows WHERE (UserId = @me AND TargetId = @u) OR (UserId = @u AND TargetId = @me)", me, id);
        }
        else Run(conn, "DELETE FROM dbo.Blocks WHERE UserId = @me AND TargetId = @u", me, id);
        return Social.State(ctx, conn);
    }

    /* ---------- tercihler ---------- */
    private static List<string> PostIds(Dictionary<string, object> d, string k)
    {
        List<string> l = new List<string>();
        foreach (object o in Items.Seq(d, k)) { string s = o as string; if (s != null && RxPost.IsMatch(s) && !l.Contains(s) && l.Count < 200) l.Add(s); }
        return l;
    }

    // Gelen alanlar değişir, gelmeyenler olduğu gibi kalır
    public static object PrefsSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("prefs:" + me, 60, 60);
        return Db.Held(conn, "uw-prefs:" + me, delegate
        {
            string old = "";
            Run(conn, "IF NOT EXISTS (SELECT 1 FROM dbo.Prefs WHERE UserId = @me) INSERT INTO dbo.Prefs (UserId) VALUES (@me)", me, 0);
            using (SqlCommand cmd = new SqlCommand("SELECT Data FROM dbo.Prefs WHERE UserId = @me", conn)) { cmd.Parameters.AddWithValue("@me", me); old = (string)cmd.ExecuteScalar(); }
            Dictionary<string, object> p = (Dictionary<string, object>)Teams.ParseAnswers(old);
            if (d.ContainsKey("saved")) p["saved"] = PostIds(d, "saved");
            if (d.ContainsKey("hidden")) p["hidden"] = PostIds(d, "hidden");
            if (d.ContainsKey("theme")) p["theme"] = Api.Str(d, "theme") == "dark" ? "dark" : "light";
            object v;
            if (d.TryGetValue("notif", out v) && v is Dictionary<string, object>)
            {
                Dictionary<string, object> n = new Dictionary<string, object>();
                foreach (string k in NoticeKinds) n[k] = !((Dictionary<string, object>)v).ContainsKey(k) || Api.Bool((Dictionary<string, object>)v, k);
                p["notif"] = n;
            }
            if (d.ContainsKey("drafts"))
            {
                List<object> drafts = new List<object>();
                foreach (object o in Items.Seq(d, "drafts"))
                {
                    Dictionary<string, object> s = o as Dictionary<string, object>;
                    if (s == null || drafts.Count >= 3) continue;
                    Dictionary<string, object> c = new Dictionary<string, object>();
                    c["text"] = Api.Clean(Api.Str(s, "text"), 2000); c["target"] = Api.Clean(Api.Str(s, "target"), 40);
                    c["visibility"] = Api.Clean(Api.Str(s, "visibility"), 20); c["location"] = Api.Clean(Api.Str(s, "location"), 80); c["feeling"] = Api.Clean(Api.Str(s, "feeling"), 40);
                    if (((string)c["text"]).Length > 0) drafts.Add(c);
                }
                p["drafts"] = drafts;
            }
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Prefs SET Data = @d" + (d.ContainsKey("bio") ? ", Bio = @b" : "") + (d.ContainsKey("vis") ? ", Vis = @v" : "") + " WHERE UserId = @me", conn))
            {
                string vis = Api.Str(d, "vis");
                cmd.Parameters.AddWithValue("@me", me);
                cmd.Parameters.Add("@d", SqlDbType.NVarChar, -1).Value = new JavaScriptSerializer().Serialize(p);
                cmd.Parameters.Add("@b", SqlDbType.NVarChar, 160).Value = Api.Clean(Api.Str(d, "bio"), 160);
                cmd.Parameters.Add("@v", SqlDbType.VarChar, 12).Value = vis == "all" || vis == "members" ? vis : "staff";
                cmd.ExecuteNonQuery();
            }
            return (object)Ok();
        });
    }

    // Site yöneticisi: üyenin hakkında yazısını değiştirir, profil / kapak fotoğrafını kaldırır (yetki Admin.ProfileSet'te denetlenir)
    public static void Moderate(SqlConnection conn, int user, string bio, bool noPhoto, bool noCover)
    {
        List<string> gone = new List<string>();
        using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Prefs (UserId) SELECT @u WHERE NOT EXISTS (SELECT 1 FROM dbo.Prefs WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @u); UPDATE dbo.Prefs SET Bio = @b, Photo = CASE WHEN @p = 1 THEN '' ELSE Photo END, Cover = CASE WHEN @c = 1 THEN '' ELSE Cover END " +
            "OUTPUT DELETED.Photo, DELETED.Cover WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@b", SqlDbType.NVarChar, 160).Value = bio;
            cmd.Parameters.Add("@p", SqlDbType.Bit).Value = noPhoto; cmd.Parameters.Add("@c", SqlDbType.Bit).Value = noCover;
            using (SqlDataReader rd = cmd.ExecuteReader())
                if (rd.Read()) { if (noPhoto) gone.Add(rd.GetString(0)); if (noCover) gone.Add(rd.GetString(1)); }
        }
        foreach (string k in gone) if (k.Length > 0) Uploads.Remove(conn, k);
        if (gone.Count > 0) Uploads.Sweep();
    }

    // Profil ya da kapak fotoğrafı; key boşsa kaldırılır
    public static object PhotoSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string col = Api.Str(d, "slot") == "cover" ? "Cover" : "Photo";
        string key = Api.Str(d, "key");
        if (key.Length > 0 && !Uploads.IsKey(key)) throw new ApiException(400, Api.Err("Geçersiz fotoğraf."));
        if (key.Length > 0 && !Uploads.Attach(conn, null, me, key, Uploads.OfUser)) throw new ApiException(400, Api.Err("Fotoğraf bulunamadı; yeniden seç."));
        Run(conn, "IF NOT EXISTS (SELECT 1 FROM dbo.Prefs WHERE UserId = @me) INSERT INTO dbo.Prefs (UserId) VALUES (@me)", me, 0);
        string old;
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Prefs SET " + col + " = @k OUTPUT DELETED." + col + " WHERE UserId = @me", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = key;
            old = cmd.ExecuteScalar() as string;
        }
        if (!string.IsNullOrEmpty(old) && old != key) { Uploads.Remove(conn, old); Uploads.Sweep(); }
        Dictionary<string, object> r = Ok();
        r["src"] = Src(key);
        return r;
    }
}
