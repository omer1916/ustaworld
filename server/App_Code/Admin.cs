// Ustaworld · site yöneticisi paneli (#/yonetici): genel durum, üye listesi, üye bilgisi ve silme, topluluk ve sponsor istatistikleri, danışman atama
// Her işlemde yetki yeniden denetlenir (Teams.IsAdminUser): web.config "SiteAdmins" e-postaları değişiklik yapabilir; admin etiketliler (dbo.SiteAdmins) yalnızca okur (Teams.IsViewer).
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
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
        r["ok"] = true; r["counts"] = n; r["advisors"] = advisors;
        r["mail"] = Mail.Configured; r["mailErrors"] = Mail.LastErrors(5); r["photos"] = R2.Configured;
        return r;
    }

    public static object Users(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Look(ctx, conn);
        string q = Api.Clean(Api.Str(d, "q"), 60);
        int page;
        if (!int.TryParse(Api.Str(d, "page"), out page) || page < 0 || page > 10000) page = 0;
        string like = "%" + q.Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]") + "%";
        List<object> list = new List<object>();
        HashSet<int> granted = Teams.Tagged(conn);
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
                    u["tag"] = !(bool)u["admin"] && granted.Contains(rd.GetInt32(0));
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
        bool tagged = Look(ctx, conn);
        Accounts.User u = Member(conn, d);
        Dictionary<string, object> p = Accounts.Public(u);
        p.Remove("algo"); p["id"] = u.Id;
        if (tagged) { p["phone"] = ""; p["note"] = ""; }   // telefon ve kayıt notunu yalnızca site yöneticisi görür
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
        p["communities"] = comms; p["roles"] = Teams.RolesOf(conn, u.Id); p["counts"] = n;
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["user"] = p;
        return r;
    }

    // Üyenin profilinde paylaştıkları: hakkında yazısı ve fotoğraflar. Diğer yöneticilerin profiline dokunulmaz.
    public static object ProfileSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Require(ctx, conn);
        Accounts.User u = Member(conn, d);
        if (u.Id != me && Accounts.IsAdmin(u)) throw new ApiException(403, Api.Err("Başka bir site yöneticisinin profili buradan değiştirilemez."));
        People.Moderate(conn, u.Id, Api.Clean(Api.Str(d, "bio"), 160), Api.Bool(d, "noPhoto"), Api.Bool(d, "noCover"));
        Items.Log(conn, me, "", "@" + u.Username + " profili site yöneticisi tarafından düzenlendi");
        People.Notice(conn, u.Id, "community", "Site yönetimi profilini düzenledi.", "#/profil", me, "");
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true;
        return r;
    }

    // Admin etiketi verir ya da alır. Etiketli hesap paneli yalnızca izler.
    public static object AdminSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Require(ctx, conn);
        Accounts.User u = Member(conn, d);
        bool on = Api.Bool(d, "on");
        if (Accounts.IsAdmin(u)) throw new ApiException(400, Api.Err("Bu hesap zaten site yöneticisi."));
        if (on && !u.EmailVerified) throw new ApiException(400, Api.Err("Önce üyenin e-postasını doğrulaması gerekiyor."));
        if (on && u.EduKind == "sponsor") throw new ApiException(400, Api.Err("Sponsor hesabına admin etiketi verilemez."));
        int n;
        using (SqlCommand cmd = new SqlCommand(on
            ? "INSERT INTO dbo.SiteAdmins (UserId, ById) SELECT @u, @me WHERE NOT EXISTS (SELECT 1 FROM dbo.SiteAdmins WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @u)"
            : "DELETE FROM dbo.SiteAdmins WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", u.Id);
            if (on) cmd.Parameters.AddWithValue("@me", me);
            n = cmd.ExecuteNonQuery();
        }
        if (n > 0)
        {
            Items.Log(conn, me, "", "@" + u.Username + (on ? " hesabına admin etiketi verildi" : " hesabının admin etiketi alındı"));
            People.Notice(conn, u.Id, "community", on ? "Sana admin etiketi verildi. Sayfayı yenileyince hesap menüsünden yönetici panelini izleyebilirsin." : "Admin etiketin kaldırıldı.", on ? "#/yonetici" : "#/profil", me, "");
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["tag"] = on;
        return r;
    }

    // Üyeyi ve ona ait her şeyi kalıcı siler. Kendisi ve diğer site yöneticileri buradan silinemez.
    public static object UserDelete(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Require(ctx, conn);
        Accounts.User u = Member(conn, d);
        if (u.Id == me) throw new ApiException(400, Api.Err("Kendi hesabını buradan silemezsin; Ayarlar'dan silebilirsin."));
        if (Accounts.IsAdmin(u)) throw new ApiException(403, Api.Err("Site yöneticisinin hesabı buradan silinemez."));
        Accounts.Wipe(conn, u.Id);
        Items.Log(conn, me, "", "@" + u.Username + " hesabı site yöneticisi tarafından silindi");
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
        Require(ctx, conn);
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
        using (SqlCommand cmd = new SqlCommand(on
            ? "UPDATE dbo.CommunityRoles SET Role = 'advisor' WHERE UserId = @u AND Community = @c; " +
              "IF @@ROWCOUNT = 0 INSERT INTO dbo.CommunityRoles (UserId, Community, Role) VALUES (@u, @c, 'advisor')"
            : "DELETE FROM dbo.CommunityRoles WHERE UserId = @u AND Community = @c AND Role = 'advisor'", conn))
        {
            cmd.Parameters.AddWithValue("@u", id);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            try { cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }   // aynı anda gelen iki atama
        }
        Dictionary<string, object> r = Summary(conn);
        r["name"] = name;
        return r;
    }
}
