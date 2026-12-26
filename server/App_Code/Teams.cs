// Ustaworld · topluluk yönetimi: danışman akademisyen, lider, moderatör; üyelik ve etkinlik kaydı onayları
// Yetki her istekte sunucuda yeniden hesaplanır; tarayıcının söylediği rol dikkate alınmaz.
//   advisor   : yönetici panelinden atanan ya da web.config "Advisors" ayarındaki @uludag.edu.tr personeli; lideri öğrenci numarasıyla atar
//   (site yöneticisi) : web.config "SiteAdmins" ayarındaki, kodla doğrulanmış e-postalar; bütün topluluklarda advisor yetkisi
//   (taglar) : panelden tag ya da tek tek yetki verilen hesaplar (dbo.SiteAdmins). Tagların ve aşağıdaki görevlerin ne yapabildiği onaylı yetki formundan gelir (Access.cs)
//   leader    : üyelik başvurularını onaylar, moderatör atar, etkinlik kayıtlarını onaylar
//   moderator : etkinlik kayıtlarını görür ve onaylar, bekleyen başvuruları görür
using System;
using System.Collections;
using System.Collections.Generic;
using System.Configuration;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class Teams
{
    private static readonly Regex RxAnswerKey = new Regex("^[A-Za-z0-9_]{1,20}$");
    private static readonly Regex RxStudentNo = new Regex("^[0-9A-Za-z]{4,15}$");
    private const int RosterSize = 500;
    private const int RequestSize = 300;               // topluluk başına gösterilen bekleyen başvuru
    private const int RegSize = 300;                   // etkinlik başına gösterilen kayıt (önce onaylı ve bekleyenler)
    private const string PersonCols = "u.Id, u.Username, u.Name, u.Dept, u.City, u.StudentNo, u.Grad, u.GradYear";

    /* ---------- kim hangi toplulukta ne ---------- */
    // web.config: <add key="Advisors" value="kullaniciadi:doga,kodkahve;baskasi:foto" />
    // Yalnızca @uludag.edu.tr (personel) e-postalı hesaplar danışman olabilir. E-posta doğrulaması açılana kadar bu adres
    // kanıtlanmış sayılmaz: listeye yalnızca sahibini bildiğin, açılmış hesapların adını yaz; hesap silinirse satırı da sil.
    // Listedeki adlarla yeni hesap açılamaz (IsReserved): silinen danışmanın adını başkası alıp yetkisini kullanamaz.
    public static bool IsReserved(string username)
    {
        string cfg = ConfigurationManager.AppSettings["Advisors"] ?? "";
        foreach (string part in cfg.Split(';'))
        {
            int i = part.IndexOf(':');
            if (i > 0 && string.Equals(part.Substring(0, i).Trim(), username, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    // web.config: <add key="SiteAdmins" value="ad@ornek.com;ikinci@ornek.com" />
    // Yetki kullanıcı adına değil e-postaya bağlıdır ve yalnızca adres kodla doğrulanmışsa verilir.
    public static bool IsSiteAdmin(string email)
    {
        if (string.IsNullOrEmpty(email)) return false;
        foreach (string part in (ConfigurationManager.AppSettings["SiteAdmins"] ?? "").Split(';'))
            if (part.Trim().Length > 0 && string.Equals(part.Trim(), email, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    public static bool IsAdminUser(SqlConnection conn, int me)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT Email FROM dbo.Users WHERE Id = @me AND EmailVerified = 1", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            return IsSiteAdmin(cmd.ExecuteScalar() as string);
        }
    }

    // Yönetici panelini görebilir mi: site yöneticisi ya da admin etiketli hesap. Yalnızca OKUMA işlemlerinde kullanılır;
    // değişiklik yapan her işlem IsAdminUser ya da Can ister.
    public static bool IsViewer(SqlConnection conn, int me)
    {
        return Can(conn, me, "look");
    }

    // Kişiye tagının dışında tek tek verilen yetkiler (dbo.SiteAdmins.Perms, virgülle ayrılır). "look" saklanmaz, Access.Effective ekler.

    public static List<string> SplitPerms(string s)
    {
        List<string> list = new List<string>();
        string[] parts = (s ?? "").Split(',');
        foreach (string p in Access.Site) if (p != "look" && Array.IndexOf(parts, p) >= 0) list.Add(p);
        return list;
    }

    public static List<string> PermsOf(SqlConnection conn, int me)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT s.Tag + ':' + s.Perms FROM dbo.SiteAdmins s JOIN dbo.Users u ON u.Id = s.UserId WHERE s.UserId = @me AND u.EmailVerified = 1", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            string s = cmd.ExecuteScalar() as string;
            if (s == null) return new List<string>();
            int i = s.IndexOf(':');
            return Access.Effective(s.Substring(0, i), s.Substring(i + 1));
        }
    }

    // Site yöneticisi her yetkiye sahiptir
    public static bool Can(SqlConnection conn, int me, string perm)
    {
        return IsAdminUser(conn, me) || PermsOf(conn, me).Contains(perm);
    }

    // Tag ya da yetki verilen, e-postası doğrulanmış hesaplar ve taglarının adı (tagı yoksa boş)
    public static Dictionary<int, string> TagNames(SqlConnection conn)
    {
        Dictionary<int, string> r = new Dictionary<int, string>();
        using (SqlCommand cmd = new SqlCommand("SELECT s.UserId, s.Tag FROM dbo.SiteAdmins s JOIN dbo.Users u ON u.Id = s.UserId WHERE u.EmailVerified = 1", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read()) { Access.Tag t = Access.TagOf(rd.GetString(1)); r[rd.GetInt32(0)] = t == null ? "" : t.Name; }
        return r;
    }

    public static HashSet<int> Tagged(SqlConnection conn) { return new HashSet<int>(TagNames(conn).Keys); }

    // Site yöneticilerinin hesapları
    public static HashSet<int> AdminIds(SqlConnection conn)
    {
        HashSet<int> ids = new HashSet<int>();
        foreach (string part in (ConfigurationManager.AppSettings["SiteAdmins"] ?? "").Split(';'))
        {
            if (part.Trim().Length == 0) continue;
            using (SqlCommand cmd = new SqlCommand("SELECT Id FROM dbo.Users WHERE Email = @e AND EmailVerified = 1", conn))
            {
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = part.Trim();
                object v = cmd.ExecuteScalar();
                if (v != null) ids.Add((int)v);
            }
        }
        return ids;
    }

    public static List<string> AdvisesOf(SqlConnection conn, int me)
    {
        List<string> list = new List<string>();
        if (IsAdminUser(conn, me)) { list.AddRange(Social.Communities.Keys); return list; }
        string cfg = ConfigurationManager.AppSettings["Advisors"] ?? "";
        string username = null;
        using (SqlCommand cmd = new SqlCommand("SELECT Username, EduKind FROM dbo.Users WHERE Id = @me", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                if (rd.Read())
                    if (rd.GetString(1) == "personel") username = rd.GetString(0);
        }
        if (string.IsNullOrEmpty(username)) return list;
        // Yönetici panelinden atananlar
        using (SqlCommand cmd = new SqlCommand("SELECT Community FROM dbo.CommunityRoles WHERE UserId = @me AND Role = 'advisor'", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read()) if (Social.Communities.ContainsKey(rd.GetString(0))) list.Add(rd.GetString(0));
        }
        foreach (string part in cfg.Split(';'))
        {
            int i = part.IndexOf(':');
            if (i <= 0 || !string.Equals(part.Substring(0, i).Trim(), username, StringComparison.OrdinalIgnoreCase)) continue;
            foreach (string c in part.Substring(i + 1).Split(','))
            {
                string t = c.Trim();
                if (Social.Communities.ContainsKey(t) && !list.Contains(t)) list.Add(t);
            }
        }
        return list;
    }

    public static Dictionary<string, string> RolesOf(SqlConnection conn, int me)
    {
        Dictionary<string, string> r = new Dictionary<string, string>();
        using (SqlCommand cmd = new SqlCommand("SELECT Community, Role FROM dbo.CommunityRoles WHERE UserId = @me", conn))
        {
            cmd.Parameters.AddWithValue("@me", me);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read()) if (Social.Communities.ContainsKey(rd.GetString(0))) r[rd.GetString(0)] = rd.GetString(1);
        }
        // "admin": site yöneticisi. Her topluluğun danışmanı gibi görünür, ama yetkileri formdan kısılamaz.
        string top = IsAdminUser(conn, me) ? "admin" : "advisor";
        foreach (string c in AdvisesOf(conn, me)) r[c] = top;
        return r;
    }

    // Tarayıcıya giden görev adları
    public static Dictionary<string, string> Shown(Dictionary<string, string> roles)
    {
        Dictionary<string, string> r = new Dictionary<string, string>();
        foreach (KeyValuePair<string, string> kv in roles) r[kv.Key] = kv.Value == "admin" ? "advisor" : kv.Value;
        return r;
    }

    // Üye listesini görmesi gereken bir işi var mı
    private static bool NeedsRoster(Dictionary<string, string> roles, string c)
    {
        return Access.May(roles, c, "lead") || Access.May(roles, c, "mod") || Access.May(roles, c, "members") || Access.May(roles, c, "tags");
    }

    private static bool CanModerateEvent(Dictionary<string, string> roles, Social.EventInfo info)
    {
        foreach (string c in info.Communities) if (Access.May(roles, c, "regs")) return true;
        return false;
    }

    /* ---------- kayıt formu yanıtları ---------- */
    public static string ReadAnswers(Dictionary<string, object> d)
    {
        object v;
        if (!d.TryGetValue("answers", out v) || v == null) return "";
        Dictionary<string, object> src = v as Dictionary<string, object>;
        if (src == null) throw new ApiException(400, Api.Err("Geçersiz form yanıtı."));
        if (src.Count > 20) throw new ApiException(400, Api.Err("Formda çok fazla alan var."));
        Dictionary<string, string> clean = new Dictionary<string, string>();
        foreach (KeyValuePair<string, object> kv in src)
        {
            if (!RxAnswerKey.IsMatch(kv.Key)) throw new ApiException(400, Api.Err("Geçersiz form alanı."));
            if (kv.Value == null) continue;
            if (kv.Value is IDictionary || (kv.Value is IEnumerable && !(kv.Value is string))) throw new ApiException(400, Api.Err("Geçersiz form yanıtı."));
            string s = Api.Clean(Convert.ToString(kv.Value, System.Globalization.CultureInfo.InvariantCulture), 600);
            if (s.Length > 0) clean[kv.Key] = s;
        }
        string json = new JavaScriptSerializer().Serialize(clean);
        if (json.Length > 4000) throw new ApiException(400, Api.Err("Form yanıtları çok uzun."));
        return clean.Count == 0 ? "" : json;
    }

    public static object ParseAnswers(string s)
    {
        if (string.IsNullOrEmpty(s)) return new Dictionary<string, object>();
        try { return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(s) ?? new Dictionary<string, object>(); }
        catch (Exception) { return new Dictionary<string, object>(); }
    }

    private static Dictionary<string, object> Person(SqlDataReader rd, int o, bool full)
    {
        Dictionary<string, object> u = new Dictionary<string, object>();
        u["id"] = rd.GetInt32(o); u["username"] = rd.GetString(o + 1); u["name"] = rd.GetString(o + 2); u["dept"] = rd.GetString(o + 3); u["city"] = rd.GetString(o + 4);
        if (full) { u["studentNo"] = rd.GetString(o + 5); u["grad"] = rd.GetBoolean(o + 6); u["gradYear"] = rd.GetString(o + 7); }
        return u;
    }

    // "c IN (...)" için parametreler
    public static string InList(SqlCommand cmd, string prefix, List<string> values, int size)
    {
        List<string> names = new List<string>();
        for (int i = 0; i < values.Count; i++)
        {
            string n = "@" + prefix + i;
            cmd.Parameters.Add(n, SqlDbType.VarChar, size).Value = values[i];
            names.Add(n);
        }
        return string.Join(", ", names);
    }

    /* ---------- state yanıtına eklenenler ---------- */
    public static void AddTo(Dictionary<string, object> r, SqlConnection conn, int me)
    {
        Dictionary<string, string> roles = RolesOf(conn, me);
        Dictionary<string, object> rolesOut = new Dictionary<string, object>();
        List<string> advises = new List<string>();
        Dictionary<string, object> may = new Dictionary<string, object>();   // topluluk → yapabildikleri (Access.Comm)
        foreach (KeyValuePair<string, string> kv in Shown(roles)) { rolesOut[kv.Key] = kv.Value; if (kv.Value == "advisor") advises.Add(kv.Key); }
        foreach (string c in roles.Keys)
        {
            List<string> can = new List<string>();
            foreach (string p in Access.Comm) if (Access.May(roles, c, p)) can.Add(p);
            may[c] = can;
        }
        r["roles"] = rolesOut; r["may"] = may;
        r["advises"] = advises;

        // Toplulukların ekibi (lider ve moderatörler) herkese görünür
        Dictionary<string, object> teams = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand("SELECT cr.Community, cr.Role, " + PersonCols + " FROM dbo.CommunityRoles cr JOIN dbo.Users u ON u.Id = cr.UserId ORDER BY cr.CreatedAt", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                string c = rd.GetString(0);
                if (!Social.Communities.ContainsKey(c)) continue;
                Dictionary<string, object> p = Person(rd, 2, false);
                p["role"] = rd.GetString(1);
                object l;
                if (!teams.TryGetValue(c, out l)) teams[c] = l = new List<object>();
                ((List<object>)l).Add(p);
            }
        r["teams"] = teams;

        List<string> managed = new List<string>(roles.Keys);
        List<string> led = new List<string>();
        foreach (string c in managed) if (NeedsRoster(roles, c)) led.Add(c);
        List<string> events = new List<string>();
        foreach (KeyValuePair<string, Social.EventInfo> kv in Social.Events) if (CanModerateEvent(roles, kv.Value)) events.Add(kv.Key);
        r["events"] = EventStore.List(conn, me, roles, events);
        AddStaff(r, conn, me, events);

        Dictionary<string, object> manage = new Dictionary<string, object>();
        List<object> requests = new List<object>();
        Dictionary<string, object> rosters = new Dictionary<string, object>();
        Dictionary<string, object> regs = new Dictionary<string, object>();
        if (managed.Count > 0)
        {
            using (SqlCommand cmd = new SqlCommand())
            {
                cmd.Connection = conn;
                cmd.CommandText = "SELECT m.Community, m.CreatedAt, " + PersonCols + " FROM (SELECT Community, UserId, CreatedAt, " +
                                  "ROW_NUMBER() OVER (PARTITION BY Community ORDER BY CreatedAt) AS N FROM dbo.Memberships " +
                                  "WHERE Status = 'pending' AND Community IN (" + InList(cmd, "c", managed, 40) + ")) m " +
                                  "JOIN dbo.Users u ON u.Id = m.UserId WHERE m.N <= " + RequestSize + " ORDER BY m.CreatedAt";
                using (SqlDataReader rd = cmd.ExecuteReader())
                    while (rd.Read())
                    {
                        Dictionary<string, object> q = new Dictionary<string, object>();
                        q["community"] = rd.GetString(0); q["ts"] = Api.Ms(rd.GetDateTime(1)); q["user"] = Person(rd, 2, true);
                        requests.Add(q);
                    }
            }
        }
        foreach (string c in led)
        {
            List<object> list = new List<object>();
            using (SqlCommand cmd = new SqlCommand("SELECT TOP (" + RosterSize + ") " + PersonCols + " FROM dbo.Memberships m JOIN dbo.Users u ON u.Id = m.UserId " +
                                                   "WHERE m.Community = @c AND m.Status = 'member' ORDER BY u.Name", conn))
            {
                cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
                using (SqlDataReader rd = cmd.ExecuteReader())
                    while (rd.Read()) list.Add(Person(rd, 0, true));
            }
            rosters[c] = list;
        }
        if (events.Count > 0)
        {
            using (SqlCommand cmd = new SqlCommand())
            {
                cmd.Connection = conn;
                cmd.CommandText = "SELECT r.EventId, r.Status, r.Answers, r.CreatedAt, " + PersonCols + " FROM (SELECT EventId, UserId, Status, Answers, CreatedAt, " +
                                  "ROW_NUMBER() OVER (PARTITION BY EventId ORDER BY CASE Status WHEN 'going' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, CreatedAt) AS N " +
                                  "FROM dbo.EventRsvps WHERE Status IN ('pending', 'going', 'rejected') AND EventId IN (" + InList(cmd, "e", events, 24) + ")) r " +
                                  "JOIN dbo.Users u ON u.Id = r.UserId WHERE r.N <= " + RegSize + " ORDER BY r.CreatedAt";
                using (SqlDataReader rd = cmd.ExecuteReader())
                    while (rd.Read())
                    {
                        Dictionary<string, object> g = new Dictionary<string, object>();
                        g["status"] = rd.GetString(1); g["answers"] = ParseAnswers(rd.GetString(2)); g["ts"] = Api.Ms(rd.GetDateTime(3)); g["user"] = Person(rd, 4, true);
                        object l;
                        if (!regs.TryGetValue(rd.GetString(0), out l)) regs[rd.GetString(0)] = l = new List<object>();
                        ((List<object>)l).Add(g);
                    }
            }
            foreach (string ev in events) if (!regs.ContainsKey(ev)) regs[ev] = new List<object>();
        }
        manage["requests"] = requests;
        manage["rosters"] = rosters;
        manage["regs"] = regs;
        r["manage"] = manage;
    }

    // Etkinlik ekipleri herkese görünür (topluluk ekibi gibi); kişi görevli olduğu etkinliğin kayıtlarını da görür
    private static void AddStaff(Dictionary<string, object> r, SqlConnection conn, int me, List<string> events)
    {
        Dictionary<string, List<object>> staff = new Dictionary<string, List<object>>();
        List<string> mine = new List<string>();
        using (SqlCommand cmd = new SqlCommand("SELECT s.EventId, s.Role, " + PersonCols + " FROM dbo.EventStaff s JOIN dbo.Users u ON u.Id = s.UserId ORDER BY s.CreatedAt", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                string ev = rd.GetString(0);
                Dictionary<string, object> p = Person(rd, 2, false);
                p["role"] = rd.GetString(1);
                if (!staff.ContainsKey(ev)) staff[ev] = new List<object>();
                staff[ev].Add(p);
                if (rd.GetInt32(2) == me) mine.Add(ev);
            }
        Dictionary<string, string> may = new Dictionary<string, string>();
        foreach (string ev in mine)
        {
            string role;
            try { role = EventStore.StaffRole(conn, me, ev, EventStore.Get(conn, ev)); }
            catch (ApiException) { continue; }
            if (role.Length == 0) continue;
            may[ev] = role;
            if (!events.Contains(ev)) events.Add(ev);
        }
        r["eventStaff"] = staff; r["eventMay"] = may;
    }

    /* ---------- işlemler: sonuç güncel state ---------- */
    public static int UserOf(Dictionary<string, object> d)
    {
        int id;
        if (!int.TryParse(Api.Str(d, "user"), out id) || id <= 0) throw new ApiException(400, Api.Err("Kullanıcı bulunamadı."));
        return id;
    }

    // Lider üyelik başvurusunu onaylar ya da reddeder
    public static object MemberDecide(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string c = Social.CommunityOf(d);
        int user = UserOf(d);
        bool ok = Api.Bool(d, "ok");
        if (!Access.May(RolesOf(conn, me), c, "members")) throw new ApiException(403, Api.Err("Üyelik başvurularını onaylama yetkin yok."));
        using (SqlCommand cmd = new SqlCommand(ok
            ? "UPDATE dbo.Memberships SET Status = 'member' WHERE UserId = @u AND Community = @c AND Status = 'pending'"
            : "DELETE FROM dbo.Memberships WHERE UserId = @u AND Community = @c AND Status = 'pending'", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            if (cmd.ExecuteNonQuery() == 0) throw new ApiException(404, Api.Err("Başvuru bulunamadı; başka bir yetkili sonuçlandırmış olabilir."));
        }
        People.Notice(conn, user, "request", ok ? "üyeliğin onaylandı. Hoş geldin!" : "üyelik başvurun bu kez onaylanmadı.", "#/topluluk/" + c, 0, c);
        Items.Log(conn, me, c, People.NameOf(conn, user) + " üyelik başvurusu " + (ok ? "onaylandı" : "reddedildi"));
        return Social.State(ctx, conn);
    }

    // Lider bir üyeyi moderatör yapar ya da moderatörlükten alır
    public static object ModSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string c = Social.CommunityOf(d);
        int user = UserOf(d);
        bool on = Api.Bool(d, "on");
        if (!Access.May(RolesOf(conn, me), c, "mod")) throw new ApiException(403, Api.Err("Moderatör atama yetkin yok."));
        if (on && !Social.IsMember(conn, user, c)) throw new ApiException(400, Api.Err("Moderatör yalnızca topluluk üyeleri arasından seçilir."));
        using (SqlCommand cmd = new SqlCommand(on
            ? "IF NOT EXISTS (SELECT 1 FROM dbo.CommunityRoles WHERE UserId = @u AND Community = @c) INSERT INTO dbo.CommunityRoles (UserId, Community, Role) VALUES (@u, @c, 'moderator')"
            : "DELETE FROM dbo.CommunityRoles WHERE UserId = @u AND Community = @c AND Role = 'moderator'", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            int n = 0;
            try { n = cmd.ExecuteNonQuery(); }
            catch (SqlException ex) { if (ex.Number != 2627) throw; }
            if (n > 0)
            {
                People.Notice(conn, user, "community", on ? "seni moderatör yaptı." : "moderatörlük görevin sona erdi.", "#/topluluk/" + c, 0, c);
                Items.Log(conn, me, c, People.NameOf(conn, user) + (on ? " moderatör olarak atandı" : " moderatörlükten alındı"));
            }
        }
        return Social.State(ctx, conn);
    }

    // Danışman akademisyen lideri öğrenci numarasıyla atar; eski lider moderatör olarak kalır
    public static object LeadAssign(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string c = Social.CommunityOf(d);
        string no = Api.Str(d, "studentNo").Trim();
        bool may = Access.May(RolesOf(conn, me), c, "lead"), own = may && AdvisesOf(conn, me).Contains(c);
        if (!may && !Can(conn, me, "roles")) throw new ApiException(403, Api.Err("Bu topluluğun liderini atama yetkin yok."));
        if (!RxStudentNo.IsMatch(no)) throw new ApiException(400, Api.Err("Geçerli bir öğrenci numarası yaz (4–15 harf ya da rakam)."));
        int user = 0;
        using (SqlCommand cmd = new SqlCommand("SELECT TOP 2 Id FROM dbo.Users WHERE StudentNo = @s" + (Mail.Configured ? " AND EmailVerified = 1" : ""), conn))
        {
            cmd.Parameters.Add("@s", SqlDbType.VarChar, 15).Value = no.ToUpperInvariant();
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                int n = 0;
                while (rd.Read()) { user = rd.GetInt32(0); n++; }
                if (n == 0) throw new ApiException(404, Api.Err("Bu öğrenci numarasıyla kayıtlı üye bulunamadı."));
                if (n > 1) throw new ApiException(409, Api.Err("Bu öğrenci numarası birden fazla hesapta var; site yöneticisine haber ver."));
            }
        }
        if (!own && user == me) throw new ApiException(403, Api.Err("Kendini lider yapamazsın; bunu site yöneticisi yapar."));
        // İlk istek yalnızca bulunan hesabı gösterir; rol, danışman o hesabı onaylayınca ("confirm" = hesabın kimliği) verilir.
        // E-posta servisi kapalıyken öğrenci numarası kanıt değildir: danışman kişiyi görüp tanımalı.
        int confirm;
        if (!int.TryParse(Api.Str(d, "confirm"), out confirm) || confirm != user)
        {
            Accounts.User u = Accounts.ById(conn, user);
            if (u == null) throw new ApiException(404, Api.Err("Bu öğrenci numarasıyla kayıtlı üye bulunamadı."));
            Dictionary<string, object> who = new Dictionary<string, object>();
            who["id"] = u.Id; who["name"] = u.Name; who["username"] = u.Username; who["dept"] = u.Dept; who["studentNo"] = u.StudentNo;
            who["created"] = Api.Ms(u.CreatedAt); who["verified"] = u.EmailVerified;
            Dictionary<string, object> ask = new Dictionary<string, object>();
            ask["ok"] = true; ask["candidate"] = who;
            return ask;
        }
        using (SqlTransaction tx = conn.BeginTransaction(IsolationLevel.Serializable))
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.CommunityRoles SET Role = 'moderator' WHERE Community = @c AND Role = 'leader' AND UserId <> @u; " +
            "MERGE dbo.CommunityRoles AS t USING (SELECT @u AS UserId, @c AS Community) AS s ON t.UserId = s.UserId AND t.Community = s.Community " +
            "WHEN MATCHED THEN UPDATE SET Role = 'leader' WHEN NOT MATCHED THEN INSERT (UserId, Community, Role) VALUES (@u, @c, 'leader'); " +
            "MERGE dbo.Memberships AS t USING (SELECT @u AS UserId, @c AS Community) AS s ON t.UserId = s.UserId AND t.Community = s.Community " +
            "WHEN MATCHED THEN UPDATE SET Status = 'member' WHEN NOT MATCHED THEN INSERT (UserId, Community, Status) VALUES (@u, @c, 'member');", conn, tx))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = c;
            cmd.ExecuteNonQuery();
            tx.Commit();
        }
        People.Notice(conn, user, "community", "topluluğunun lideri oldun.", "#/topluluk/" + c, 0, c);
        Items.Log(conn, me, c, People.NameOf(conn, user) + " topluluk lideri olarak atandı");
        Dictionary<string, object> r = (Dictionary<string, object>)Social.State(ctx, conn);
        r["assigned"] = user;
        return r;
    }

    // Etkinlik kaydını onayla (kontenjan sunucuda denetlenir) ya da reddet / onaylı kaydı iptal et
    public static object EventDecide(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        string ev = Social.EventOf(d);
        int user = UserOf(d);
        bool ok = Api.Bool(d, "ok");
        Social.EventInfo info = EventStore.Get(conn, ev);
        if (!CanModerateEvent(RolesOf(conn, me), info) && EventStore.StaffRole(conn, me, ev, info).Length == 0) throw new ApiException(403, Api.Err("Kayıtları yalnızca düzenleyen topluluğun yetkilileri onaylar."));
        int cap = info.Capacity;
        using (SqlCommand cmd = new SqlCommand(ok
            ? "UPDATE dbo.EventRsvps SET Status = 'going', DecidedAt = SYSUTCDATETIME() WHERE UserId = @u AND EventId = @e AND Status IN ('pending', 'rejected') " +
              "AND (@cap = 0 OR (SELECT COUNT(*) FROM dbo.EventRsvps WITH (UPDLOCK, HOLDLOCK) WHERE EventId = @e AND Status = 'going') < @cap)"
            : "UPDATE dbo.EventRsvps SET Status = 'rejected', DecidedAt = SYSUTCDATETIME() WHERE UserId = @u AND EventId = @e AND Status IN ('pending', 'going')", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
            cmd.Parameters.AddWithValue("@cap", cap);
            if (cmd.ExecuteNonQuery() == 0)
            {
                using (SqlCommand q = new SqlCommand("SELECT Status FROM dbo.EventRsvps WHERE UserId = @u AND EventId = @e", conn))
                {
                    q.Parameters.AddWithValue("@u", user);
                    q.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev;
                    string st = q.ExecuteScalar() as string;
                    if (st == null || st == "interested") throw new ApiException(404, Api.Err("Kayıt bulunamadı; geri çekilmiş olabilir."));
                    if (ok && st != "going") throw new ApiException(409, Api.Err("Kontenjan dolu. Kontenjanı artırabilir ya da bir kaydı iptal edebilirsin."));
                }
            }
            else People.Notice(conn, user, "event", ok ? "Etkinlik kaydın onaylandı." : "Etkinlik kaydın onaylanmadı.", "#/etkinlik/" + ev, 0, "");
        }
        return Social.State(ctx, conn);
    }
}
