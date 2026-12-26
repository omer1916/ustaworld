// Ustaworld · yetki formu: taglar (site yetkileri) ve topluluk görevlerinin yetkileri
// Tek satırlık dbo.Access tablosunda iki JSON durur: Live (geçerli olan) ve Draft (öneri). Panele giren adminler öneriyi düzenler;
// site yöneticisi onaylayınca Draft, Live olur ve bütün denetimler hemen yenisini kullanır.
// Site yöneticileri (web.config "SiteAdmins") bu formdan etkilenmez: her yetkiye sahiptirler, yetkileri kapatılamaz.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class Access
{
    // look: yönetici panelini izler. content ve announce panelsiz de kullanılır; diğerleri look'u kendiliğinden getirir.
    public static readonly string[] Site = { "look", "task", "report", "feedback", "content", "ads", "roles", "grant", "announce", "sponsor", "pages", "profile", "private", "messages", "delete" };
    private static readonly string[] NoLook = { "content", "announce" };
    public static readonly string[] Comm = { "lead", "mod", "members", "tags", "announce", "event", "eventdel", "regs", "promo", "need", "rate", "learn", "report", "profile", "posting" };
    public static readonly string[] Roles = { "advisor", "leader", "moderator" };
    private const int MaxTags = 10;
    private static readonly Regex RxTag = new Regex(@"\A[a-z0-9]{2,12}\z");

    public sealed class Tag { public string Id, Name; public List<string> Perms; }
    public sealed class Plan
    {
        public List<Tag> Tags = new List<Tag>();
        public Dictionary<string, List<string>> Roles = new Dictionary<string, List<string>>();
        public Tag Find(string id) { foreach (Tag t in Tags) if (t.Id == id) return t; return null; }
    }

    private static volatile Plan live;
    private static long loadedAt;

    /* ---------- varsayılanlar ---------- */
    private static List<string> L(string s) { return new List<string>(s.Split(' ')); }

    // Form onaylanana kadar geçerli olan düzen: tag yok, topluluk görevleri eskisi gibi
    private static Plan Default()
    {
        Plan p = new Plan();
        p.Roles["advisor"] = new List<string>(Comm);
        p.Roles["leader"] = new List<string>(Comm); p.Roles["leader"].Remove("lead");
        p.Roles["moderator"] = L("announce event regs rate report profile");
        return p;
    }

    // Formun ilk hâli
    private static Plan Seed()
    {
        Plan p = Default();
        p.Tags.Add(new Tag { Id = "ust", Name = "Üst admin", Perms = L("look task report feedback content ads roles grant announce sponsor") });
        p.Tags.Add(new Tag { Id = "admin", Name = "Admin", Perms = L("look task report feedback") });
        p.Tags.Add(new Tag { Id = "dev", Name = "Developer", Perms = L("look task feedback") });
        p.Tags.Add(new Tag { Id = "web", Name = "Webmaster", Perms = L("look task feedback content pages") });
        p.Tags.Add(new Tag { Id = "mod", Name = "Site moderatörü", Perms = L("look report content") });
        return p;
    }

    /* ---------- okuma ---------- */
    private static List<string> Pick(string[] all, object v, bool strict)
    {
        List<string> got = new List<string>(), list = new List<string>();
        IEnumerable e = v as IEnumerable;
        if (e != null && !(v is string) && !(v is IDictionary))
            foreach (object o in e)
            {
                string s = o as string;
                if (Array.IndexOf(all, s) >= 0) got.Add(s);
                else if (strict) throw new ApiException(400, Api.Err("Geçersiz yetki."));
            }
        foreach (string s in all) if (got.Contains(s)) list.Add(s);
        return list;
    }

    // look isteyen bir yetki varsa look da vardır
    private static List<string> Tidy(List<string> p)
    {
        if (!p.Contains("look")) foreach (string s in p) if (Array.IndexOf(NoLook, s) < 0) { p.Insert(0, "look"); break; }
        return p;
    }

    private static Plan Read(Dictionary<string, object> d, bool strict)
    {
        Plan p = new Plan();
        List<string> names = new List<string>();
        foreach (object o in Items.Seq(d, "tags"))
        {
            Dictionary<string, object> t = o as Dictionary<string, object>;
            if (t == null) continue;
            string id = Api.Str(t, "id"), name = Regex.Replace(Api.Clean(Api.Str(t, "name"), 60), @"\s+", " ");
            object v; t.TryGetValue("perms", out v);
            if (strict)
            {
                if (name.Length < 2 || name.Length > 24) throw new ApiException(400, Api.Err("Tag adı 2–24 karakter olmalı."));
                if (!RxTag.IsMatch(id) || p.Find(id) != null) throw new ApiException(400, Api.Err("Geçersiz tag."));
                string low = name.ToLower(new System.Globalization.CultureInfo("tr-TR"));
                if (names.Contains(low)) throw new ApiException(400, Api.Err("Aynı adla iki tag olamaz: " + name));
                if (low == "site yöneticisi") throw new ApiException(400, Api.Err("Bu ad kullanılamaz."));
                names.Add(low);
                if (p.Tags.Count >= MaxTags) throw new ApiException(400, Api.Err("En fazla " + MaxTags + " tag olabilir."));
            }
            p.Tags.Add(new Tag { Id = id, Name = name, Perms = Tidy(Pick(Site, v, strict)) });
        }
        object rs; d.TryGetValue("roles", out rs);
        Dictionary<string, object> r = rs as Dictionary<string, object>;
        if (strict && r == null) throw new ApiException(400, Api.Err("Geçersiz istek."));
        foreach (string k in Roles) { object v = null; if (r != null) r.TryGetValue(k, out v); p.Roles[k] = Pick(Comm, v, strict); }
        return p;
    }

    private static Dictionary<string, object> Out(Plan p)
    {
        List<object> tags = new List<object>();
        foreach (Tag t in p.Tags)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["id"] = t.Id; o["name"] = t.Name; o["perms"] = t.Perms;
            tags.Add(o);
        }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["tags"] = tags; r["roles"] = p.Roles;
        return r;
    }

    private static string Json(Plan p) { return new JavaScriptSerializer().Serialize(Out(p)); }
    private static Plan Parse(string s) { return Read((Dictionary<string, object>)Teams.ParseAnswers(s), false); }

    // Her isteğin başında çağrılır; başka bir işlemde onaylanan form en geç 15 saniyede buraya da gelir
    public static void Load(SqlConnection conn)
    {
        if (live != null && DateTime.UtcNow.Ticks - System.Threading.Interlocked.Read(ref loadedAt) < 15 * TimeSpan.TicksPerSecond) return;
        using (SqlCommand cmd = new SqlCommand("SELECT Live FROM dbo.Access WHERE Id = 1", conn))
        {
            string s = cmd.ExecuteScalar() as string;
            live = string.IsNullOrEmpty(s) ? Default() : Parse(s);
        }
        System.Threading.Interlocked.Exchange(ref loadedAt, DateTime.UtcNow.Ticks);
    }

    /* ---------- denetimler ---------- */
    // Topluluktaki görevi bu işe yetiyor mu. "admin": site yöneticisi
    public static bool Role(string role, string perm)
    {
        if (role == "admin") return true;
        List<string> l;
        Plan p = live;
        return p != null && p.Roles.TryGetValue(role, out l) && l.Contains(perm);
    }

    public static bool May(Dictionary<string, string> roles, string c, string perm)
    {
        string v;
        return !string.IsNullOrEmpty(c) && roles.TryGetValue(c, out v) && Role(v, perm);
    }

    // Tagın yetkileri + kişiye ayrıca verilenler. Tagı olmayan eski kayıtlar paneli izler.
    public static List<string> Effective(string tag, string extra)
    {
        Tag t = string.IsNullOrEmpty(tag) || live == null ? null : live.Find(tag);
        List<string> all = Teams.SplitPerms(extra);
        if (t == null) { if (string.IsNullOrEmpty(tag)) all.Add("look"); }
        else all.AddRange(t.Perms);
        return Tidy(Pick(Site, all, false));
    }

    public static Tag TagOf(string id) { return live == null ? null : live.Find(id ?? ""); }

    /* ---------- form ---------- */
    public static object State(SqlConnection conn)
    {
        Dictionary<string, object> r = new Dictionary<string, object>();
        using (SqlCommand cmd = new SqlCommand("SELECT a.Draft, a.Rev, a.DraftAt, d.Name, a.LiveAt, l.Name FROM dbo.Access a " +
            "LEFT JOIN dbo.Users d ON d.Id = a.DraftBy LEFT JOIN dbo.Users l ON l.Id = a.LiveBy WHERE a.Id = 1", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
        {
            bool has = rd.Read();
            r["draft"] = Out(has && rd.GetString(0).Length > 0 ? Parse(rd.GetString(0)) : Seed());
            r["rev"] = has ? rd.GetInt32(1) : 0;
            r["draftAt"] = has && !rd.IsDBNull(2) ? Api.Ms(rd.GetDateTime(2)) : 0; r["draftBy"] = has && !rd.IsDBNull(3) ? rd.GetString(3) : "";
            r["liveAt"] = has && !rd.IsDBNull(4) ? Api.Ms(rd.GetDateTime(4)) : 0; r["liveBy"] = has && !rd.IsDBNull(5) ? rd.GetString(5) : "";
        }
        r["live"] = Out(live);
        return r;
    }

    private static int Rev(Dictionary<string, object> d)
    {
        int n;
        if (!int.TryParse(Api.Str(d, "rev"), out n) || n < 0) throw new ApiException(400, Api.Err("Geçersiz istek."));
        return n;
    }

    private static ApiException Stale() { return new ApiException(409, Api.Err("Form bu arada başka bir admin tarafından değiştirildi. Güncel hâli yüklendi; seçimini yeniden yap.")); }

    // Öneriyi kaydeder: hiçbir yetki değişmez. Paneli gören herkes önerebilir.
    public static void Save(SqlConnection conn, int me, Dictionary<string, object> d)
    {
        Guard.Limit("access:" + me, 60, 3600);
        int rev = Rev(d);
        Plan p = Read(d, true);
        using (SqlCommand cmd = new SqlCommand(
            "IF NOT EXISTS (SELECT 1 FROM dbo.Access WITH (UPDLOCK, HOLDLOCK) WHERE Id = 1) INSERT INTO dbo.Access (Id, Draft, Live, Rev) VALUES (1, N'', N'', 0); " +
            "UPDATE dbo.Access SET Draft = @j, Rev = Rev + 1, DraftBy = @me, DraftAt = SYSUTCDATETIME() WHERE Id = 1 AND Rev = @r; SELECT @@ROWCOUNT", conn))
        {
            cmd.Parameters.Add("@j", SqlDbType.NVarChar, -1).Value = Json(p);
            cmd.Parameters.AddWithValue("@me", me); cmd.Parameters.AddWithValue("@r", rev);
            if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) throw Stale();
        }
        Items.Log(conn, me, "", "Yetki formunda öneri kaydedildi (onay bekliyor)");
        foreach (int id in Teams.AdminIds(conn))
            People.Notice(conn, id, "community", "yetki formunda değişiklik önerdi; onayını bekliyor.", "#/yonetici?tab=yetki", me, "");
    }

    // Site yöneticisi öneriyi onaylar: gördüğü sürüm (rev) o anda geçerli olur
    public static void Approve(SqlConnection conn, int me, Dictionary<string, object> d)
    {
        int rev = Rev(d);
        string draft = null;
        using (SqlTransaction tx = conn.BeginTransaction(IsolationLevel.Serializable))
        {
            using (SqlCommand cmd = new SqlCommand("SELECT Draft, Rev FROM dbo.Access WITH (UPDLOCK) WHERE Id = 1", conn, tx))
            using (SqlDataReader rd = cmd.ExecuteReader())
                if (rd.Read()) { if (rd.GetInt32(1) != rev) throw Stale(); draft = rd.GetString(0); }
            if (draft == null && rev != 0) throw Stale();
            if (string.IsNullOrEmpty(draft)) draft = Json(Seed());
            using (SqlCommand cmd = new SqlCommand(
                "UPDATE dbo.Access SET Live = @j, Draft = @j, Rev = Rev + 1, LiveBy = @me, LiveAt = SYSUTCDATETIME() WHERE Id = 1; " +
                "IF @@ROWCOUNT = 0 INSERT INTO dbo.Access (Id, Draft, Live, Rev, LiveBy, LiveAt) VALUES (1, @j, @j, 1, @me, SYSUTCDATETIME())", conn, tx))
            {
                cmd.Parameters.Add("@j", SqlDbType.NVarChar, -1).Value = draft;
                cmd.Parameters.AddWithValue("@me", me);
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        System.Threading.Interlocked.Exchange(ref loadedAt, 0);
        Load(conn);
        // Kaldırılan tagı taşıyanların ayrıca verilmiş yetkisi yoksa kaydı da kalkar; varsa yalnızca onlar kalır
        List<string> ids = new List<string>();
        foreach (Tag t in live.Tags) ids.Add(t.Id);
        using (SqlCommand cmd = new SqlCommand())
        {
            cmd.Connection = conn;
            string gone = "Tag <> ''" + (ids.Count > 0 ? " AND Tag NOT IN (" + Teams.InList(cmd, "t", ids, 20) + ")" : "");
            cmd.CommandText = "DELETE FROM dbo.SiteAdmins WHERE Perms = '' AND " + gone + "; UPDATE dbo.SiteAdmins SET Tag = '' WHERE " + gone;
            cmd.ExecuteNonQuery();
        }
        Items.Log(conn, me, "", "Yetki formu onaylandı ve aktifleşti");
        HashSet<int> tell = Teams.Tagged(conn);
        tell.UnionWith(Teams.AdminIds(conn));
        foreach (int id in tell) People.Notice(conn, id, "community", "yetki formunu onayladı; yeni yetkiler geçerli.", Teams.IsViewer(conn, id) ? "#/yonetici?tab=yetki" : "#/profil", me, "");
    }
}
