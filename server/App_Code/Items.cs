// Ustaworld · topluluk ve sponsor içerikleri: ihtiyaç ve destek, ilan, reklam, öne çıkarma, sponsor sayfası, eğitim, proje,
// e-dergi, etiket, form şablonu, şikâyet, geri bildirim, belge, puan, topluluk ayarı, kurumsal sayfalar ve denetim kaydı.
// Hepsi dbo.Items tablosunda tutulur: ortak alanlar sütunda, türe özel alanlar Data'da (JSON). Data'ya yalnızca burada
// denetlenen alanlar yazılır. Kişi bağları (başvuru, kayıt, üyelik, takip) dbo.ItemLinks tablosundadır.
// Yazma işlemleri tek kilit altında sırayla çalışır; sayı ve kontenjan denetimleri aynı anda gelen isteklerle aşılamaz.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class Items
{
    private const int PerDay = 40;                      // kişi başına günlük, tür başına
    private const string Gate = "uw-items";
    private static readonly Regex RxColor = new Regex(@"\A#[0-9A-F]{6}\z");
    private static readonly Regex RxDomain = new Regex(@"\A[a-z0-9-]+(\.[a-z0-9-]+)+\z");
    private static readonly string[] PledgeKinds = { "Ürün desteği", "Mekân desteği", "İndirim / kupon", "Ulaşım desteği" };
    private static readonly string[] JobTypes = { "İş", "Staj", "Yarı zamanlı", "Gönüllü" };
    private static readonly string[] JobModes = { "Yerinde", "Hibrit", "Uzaktan" };
    private static readonly string[] AdCtas = { "İncele", "Menüyü gör", "Rezervasyon", "Kirala", "Randevu al", "Hemen al", "Kayıt ol" };
    private static readonly string[] Scenes = { "coffee", "mountain", "camp", "bike", "music", "code", "city", "sea" };
    private static readonly string[] Reasons = { "Spam veya yanıltıcı", "Taciz / nefret söylemi", "Sahte hesap", "Telif ihlali", "Kişisel veri paylaşımı", "Diğer" };
    private static readonly string[] Verdicts = { "Uyarı verildi", "Kaldırıldı", "Reddedildi", "İtiraz edildi" };
    private static readonly string[] FeedbackCats = { "Öneri", "Hata bildirimi", "Şikâyet", "Diğer" };
    private static readonly string[] FeedbackStates = { "open", "reviewing", "resolved" };
    private static readonly string[] DocCats = { "cv", "sertifika", "proje" };
    private static readonly string[] TemplateFields = { "phone", "studentNo", "dept" };

    private sealed class Item
    {
        public int Id, Owner; public string Kind, Community, Ref, Status; public Dictionary<string, object> Data; public DateTime? Ends;
    }

    // Bir istekte yetki için gerekenler
    // İçerik yetkisinin kapsadığı kayıtlar (gönderi ve etkinlikler ayrıca Social.cs ve Events.cs'te)
    private static readonly string[] Shared = { "need", "listing", "training", "project", "magazine", "rating", "tag", "template" };
    private sealed class Who
    {
        public int Id, Page; public bool Admin; public List<string> Perms; public Dictionary<string, string> Roles;
        public bool Staff(string c) { return c.Length > 0 && Roles.ContainsKey(c); }
        public bool Can(string perm) { return Admin || Perms.Contains(perm); }
        // Başkasının kaydını düzenleyip silebilir mi. Reklam, bağış, belge, şikâyet ve geri bildirim kayıtları yalnızca site yöneticisinindir.
        public bool Moderates(string kind) { return Admin || (kind == "task" ? Can("task") : kind == "page" ? Can("sponsor") : Array.IndexOf(Shared, kind) >= 0 && Can("content")); }
        public bool May(string c, string perm) { return Access.May(Roles, c, perm); }   // topluluk görevinin yetkisi
    }

    /* ---------- küçük yardımcılar ---------- */
    private static ApiException Bad(string m) { return new ApiException(400, Api.Err(m)); }
    private static ApiException No(string m) { return new ApiException(403, Api.Err(m)); }
    private static ApiException Conflict(string m) { return new ApiException(409, Api.Err(m)); }

    public static List<object> Seq(Dictionary<string, object> d, string k)
    {
        List<object> l = new List<object>();
        object v;
        if (!d.TryGetValue(k, out v)) return l;
        IEnumerable e = v as IEnumerable;
        if (e != null && !(v is string) && !(v is IDictionary)) foreach (object o in e) l.Add(o);
        return l;
    }

    // Uzunluğu denetlenen tek ya da çok satırlı metin
    private static string Text(Dictionary<string, object> d, string k, int min, int max, string what, bool lines)
    {
        string s = Api.Clean(Api.Str(d, k), max + 1);
        if (!lines) s = Regex.Replace(s, @"\s+", " ");
        if (s.Length < min) throw Bad(min == 1 ? what + " boş olamaz." : what + " en az " + min + " karakter olmalı.");
        return s.Length > max ? s.Substring(0, max) : s;
    }

    private static int Num(Dictionary<string, object> d, string k, int min, int max, string what)
    {
        double v;
        if (!double.TryParse(Api.Str(d, k), NumberStyles.Float, CultureInfo.InvariantCulture, out v) || !(v >= min && v <= max)) throw Bad(what + " " + min + " ile " + max + " arasında olmalı.");
        return (int)Math.Floor(v);
    }

    private static string Pick(Dictionary<string, object> d, string k, string[] options)
    {
        string s = Api.Str(d, k);
        return Array.IndexOf(options, s) >= 0 ? s : options[0];
    }

    // Milisaniye olarak gelen tarih: şimdiden sonra, en fazla days gün içinde
    private static DateTime When(Dictionary<string, object> d, string k, int days, string what)
    {
        double ms;
        DateTime now = DateTime.UtcNow;
        if (!double.TryParse(Api.Str(d, k), NumberStyles.Float, CultureInfo.InvariantCulture, out ms) || !(ms > 0 && ms < 253402300799000d)) throw Bad(what + " geçerli bir tarih olmalı.");
        DateTime t = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms);
        if (t <= now || t > now.AddDays(days)) throw Bad(what + " bugünden sonra, en fazla " + (days > 200 ? "1 yıl" : "6 ay") + " içinde olmalı.");
        return t;
    }

    private static string Https(Dictionary<string, object> d, string k)
    {
        string s = Api.Clean(Api.Str(d, k), 400);
        Uri u;
        if (s.Length > 300 || !Uri.TryCreate(s, UriKind.Absolute, out u) || u.Scheme != "https" || !u.Host.Contains(".") || u.UserInfo.Length > 0) throw Bad("Bağlantı https:// ile başlayan geçerli bir adres olmalı.");
        return s;
    }

    private static int Days(Dictionary<string, object> d)
    {
        string s = Api.Str(d, "days");
        if (s != "3" && s != "7" && s != "14") throw Bad("Süre 3, 7 ya da 14 gün olabilir.");
        return int.Parse(s);
    }

    private static string S(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : ""; }
    private static int I(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null && !(v is string) ? Convert.ToInt32(v, CultureInfo.InvariantCulture) : 0; }
    private static string Json(object o) { return new JavaScriptSerializer().Serialize(o); }

    // "i12" ya da 12
    private static int IdOf(string s)
    {
        int id;
        if (s.StartsWith("i")) s = s.Substring(1);
        return int.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out id) ? id : 0;
    }

    /* ---------- veri erişimi ---------- */
    private const string Cols = "Id, OwnerId, Kind, Community, Ref, Status, Data, EndsAt";

    private static Item Read(SqlDataReader rd)
    {
        Item x = new Item();
        x.Id = rd.GetInt32(0); x.Owner = rd.GetInt32(1); x.Kind = rd.GetString(2); x.Community = rd.GetString(3); x.Ref = rd.GetString(4); x.Status = rd.GetString(5);
        x.Data = (Dictionary<string, object>)Teams.ParseAnswers(rd.GetString(6)); x.Ends = rd.IsDBNull(7) ? (DateTime?)null : rd.GetDateTime(7);
        return x;
    }

    private static Item Get(SqlConnection conn, int id)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT " + Cols + " FROM dbo.Items WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            using (SqlDataReader rd = cmd.ExecuteReader()) return rd.Read() ? Read(rd) : null;
        }
    }

    private static Item Need(SqlConnection conn, Dictionary<string, object> d, string kind)
    {
        Item x = Get(conn, IdOf(Api.Str(d, "id")));
        if (x == null || (kind != null && x.Kind != kind)) throw new ApiException(404, Api.Err("Kayıt bulunamadı; silinmiş olabilir."));
        return x;
    }

    // Türün, verilen alanlara uyan ilk kaydı (null: alan aranmaz)
    private static Item First(SqlConnection conn, string kind, int owner, string community, string reff)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT TOP 1 " + Cols + " FROM dbo.Items WHERE Kind = @k AND (@o = 0 OR OwnerId = @o) AND (@c IS NULL OR Community = @c) AND (@r IS NULL OR Ref = @r) ORDER BY Id DESC", conn))
        {
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 16).Value = kind;
            cmd.Parameters.AddWithValue("@o", owner);
            cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = (object)community ?? DBNull.Value;
            cmd.Parameters.Add("@r", SqlDbType.VarChar, 40).Value = (object)reff ?? DBNull.Value;
            using (SqlDataReader rd = cmd.ExecuteReader()) return rd.Read() ? Read(rd) : null;
        }
    }

    private static void Bind(SqlCommand cmd, string community, string reff, string status, object data, DateTime? ends)
    {
        cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = community;
        cmd.Parameters.Add("@r", SqlDbType.VarChar, 40).Value = reff;
        cmd.Parameters.Add("@s", SqlDbType.VarChar, 12).Value = status;
        cmd.Parameters.Add("@d", SqlDbType.NVarChar, -1).Value = Json(data);
        cmd.Parameters.Add("@e", SqlDbType.DateTime2).Value = (object)ends ?? DBNull.Value;
    }

    private static int Add(SqlConnection conn, SqlTransaction tx, string kind, int owner, string community, string reff, string status, object data, DateTime? ends)
    {
        using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Items (Kind, OwnerId, Community, Ref, Status, Data, EndsAt) OUTPUT INSERTED.Id VALUES (@k, @o, @c, @r, @s, @d, @e)", conn, tx))
        {
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 16).Value = kind;
            cmd.Parameters.AddWithValue("@o", owner);
            Bind(cmd, community, reff, status, data, ends);
            return Convert.ToInt32(cmd.ExecuteScalar());
        }
    }

    private static void Put(SqlConnection conn, Item x)
    {
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Items SET Community = @c, Ref = @r, Status = @s, Data = @d, EndsAt = @e, UpdatedAt = SYSUTCDATETIME() WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", x.Id);
            Bind(cmd, x.Community, x.Ref, x.Status, x.Data, x.Ends);
            cmd.ExecuteNonQuery();
        }
    }

    private static int Count(SqlConnection conn, string where, int me, string kind, string a, string b)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Items WHERE Kind = @k AND " + where, conn))
        {
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 16).Value = kind;
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@a", SqlDbType.NVarChar, 60).Value = a ?? "";
            cmd.Parameters.Add("@b", SqlDbType.NVarChar, 60).Value = b ?? "";
            return Convert.ToInt32(cmd.ExecuteScalar());
        }
    }

    public static bool Linked(SqlConnection conn, int item, int user, string kind)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.ItemLinks WHERE ItemId = @i AND UserId = @u AND Kind = @k", conn))
        {
            cmd.Parameters.AddWithValue("@i", item); cmd.Parameters.AddWithValue("@u", user); cmd.Parameters.Add("@k", SqlDbType.VarChar, 12).Value = kind;
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }
    }

    private static int Links(SqlConnection conn, int item, string kind)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.ItemLinks WHERE ItemId = @i AND Kind = @k", conn))
        {
            cmd.Parameters.AddWithValue("@i", item); cmd.Parameters.Add("@k", SqlDbType.VarChar, 12).Value = kind;
            return Convert.ToInt32(cmd.ExecuteScalar());
        }
    }

    private static void Link(SqlConnection conn, int item, int user, string kind, bool on)
    {
        using (SqlCommand cmd = new SqlCommand(on
            ? "IF NOT EXISTS (SELECT 1 FROM dbo.ItemLinks WHERE ItemId = @i AND UserId = @u AND Kind = @k) INSERT INTO dbo.ItemLinks (ItemId, UserId, Kind) VALUES (@i, @u, @k)"
            : "DELETE FROM dbo.ItemLinks WHERE ItemId = @i AND UserId = @u AND Kind = @k", conn))
        {
            cmd.Parameters.AddWithValue("@i", item); cmd.Parameters.AddWithValue("@u", user); cmd.Parameters.Add("@k", SqlDbType.VarChar, 12).Value = kind;
            cmd.ExecuteNonQuery();
        }
    }

    /* ---------- diğer dosyaların kullandıkları ---------- */
    public static void Log(SqlConnection conn, int me, string community, string text)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["text"] = text.Length > 300 ? text.Substring(0, 300) : text;
        Add(conn, null, "audit", me, community, "", "", d, null);
    }

    // Üyeler bu toplulukta paylaşım yapabilir mi (ayar yoksa evet)
    public static bool MembersPost(SqlConnection conn, string community)
    {
        Item x = First(conn, "comm", 0, community, null);
        return x == null || S(x.Data, "memberPosts") != "False";
    }

    // Kişinin yayındaki sponsor sayfası; yoksa 0
    public static int PageOf(SqlConnection conn, int me)
    {
        Item x = First(conn, "page", me, null, null);
        return x != null && x.Status == "active" ? x.Id : 0;
    }

    public static List<object> DocsOf(SqlConnection conn, int user)
    {
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT Id, Data, CreatedAt FROM dbo.Items WHERE Kind = 'doc' AND OwnerId = @u ORDER BY Id", conn))
        {
            cmd.Parameters.AddWithValue("@u", user);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Dictionary<string, object> d = (Dictionary<string, object>)Teams.ParseAnswers(rd.GetString(1));
                    d["id"] = rd.GetInt32(0); d["ts"] = Api.Ms(rd.GetDateTime(2)); d["src"] = People.Src(S(d, "key")); d.Remove("key");
                    list.Add(d);
                }
        }
        return list;
    }

    // user, owner'ın bir ilanına başvurdu mu (başvuran belgelerini ilan sahibiyle paylaşır)
    public static bool AppliedTo(SqlConnection conn, int owner, int user)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.ItemLinks l JOIN dbo.Items i ON i.Id = l.ItemId WHERE l.UserId = @u AND l.Kind = 'apply' AND i.OwnerId = @o AND i.Kind = 'listing'", conn))
        {
            cmd.Parameters.AddWithValue("@u", user); cmd.Parameters.AddWithValue("@o", owner);
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }
    }

    private static Who Me(HttpContext ctx, SqlConnection conn)
    {
        Who w = new Who();
        w.Id = Api.RequireUser(ctx, conn);
        w.Roles = Teams.RolesOf(conn, w.Id); w.Admin = Teams.IsAdminUser(conn, w.Id); w.Perms = Teams.PermsOf(conn, w.Id); w.Page = PageOf(conn, w.Id);
        return w;
    }

    /* ---------- state yanıtına eklenenler ----------
       Her tür için yalnızca kişinin görebileceği kayıtlar seçilir. */
    public static void AddTo(Dictionary<string, object> r, SqlConnection conn, int me, Dictionary<string, string> roles, HashSet<int> ids)
    {
        bool admin = Teams.IsAdminUser(conn, me), viewer = admin || Teams.IsViewer(conn, me);   // viewer: admin etiketi, görür
        int page = PageOf(conn, me);
        List<string> mine = new List<string>(roles.Keys);
        // Sponsor izin verdiyse, desteklediği topluluğun danışmanı ve lideri sayfanın paylaşımlarını düzenleyebilir
        HashSet<int> backers = new HashSet<int>();
        List<string> led = Led(roles);
        if (led.Count > 0)
            using (SqlCommand cmd = new SqlCommand())
            {
                cmd.Connection = conn;
                cmd.CommandText = "SELECT DISTINCT OwnerId FROM dbo.Items WHERE Kind = 'pledge' AND Status = 'approved' AND Community IN (" + Teams.InList(cmd, "c", led, 40) + ")";
                using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) backers.Add(rd.GetInt32(0));
            }
        bool seesMsgs = admin || Teams.Can(conn, me, "messages");
        Dictionary<int, Dictionary<string, object>> byId = new Dictionary<int, Dictionary<string, object>>();
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand())
        {
            cmd.Connection = conn;
            string inRoles = mine.Count == 0 ? "1 = 0" : "i.Community IN (" + Teams.InList(cmd, "c", mine, 40) + ")";
            cmd.CommandText = "SELECT x.Id, x.OwnerId, x.Kind, x.Community, x.Ref, x.Status, x.Data, x.EndsAt, x.CreatedAt, x.UpdatedAt, x.Views, x.Clicks FROM " +
                "(SELECT i.*, ROW_NUMBER() OVER (PARTITION BY i.Kind ORDER BY i.Id DESC) AS N FROM dbo.Items i WHERE " +
                "i.Kind IN ('need', 'tag', 'project', 'magazine', 'listing', 'rating', 'comm', 'site') " +
                "OR (i.Kind = 'page' AND (i.Status = 'active' OR i.OwnerId = @me OR @admin = 1)) " +
                "OR (i.Kind = 'pledge' AND (i.Status = 'approved' OR i.OwnerId = @me OR " + inRoles + ")) " +
                "OR (i.Kind IN ('ad', 'promo') AND ((i.Status = 'live' AND i.EndsAt > SYSUTCDATETIME()) OR i.OwnerId = @me OR (@admin = 1 AND i.Status <> 'draft') OR (i.Kind = 'promo' AND " + inRoles + "))) " +
                "OR (i.Kind = 'training' AND (i.Status = 'published' OR i.OwnerId = @me OR i.Ref = @u OR i.Ref = @p OR " + inRoles + ")) " +
                "OR (i.Kind = 'template' AND " + inRoles + ") " +
                "OR (i.Kind IN ('audit', 'report') AND (@admin = 1 OR " + inRoles + ")) " +
                "OR (i.Kind = 'feedback' AND (@admin = 1 OR i.OwnerId = @me)) " +
                "OR (i.Kind = 'task' AND @admin = 1) " +
                "OR (i.Kind = 'doc' AND i.OwnerId = @me)) x " +
                "WHERE x.N <= CASE x.Kind WHEN 'rating' THEN 2000 WHEN 'pledge' THEN 1000 WHEN 'tag' THEN 300 WHEN 'audit' THEN 100 WHEN 'task' THEN 500 ELSE 200 END ORDER BY x.Id DESC";
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@admin", SqlDbType.Bit).Value = viewer;
            cmd.Parameters.Add("@u", SqlDbType.VarChar, 40).Value = "u" + me;
            cmd.Parameters.Add("@p", SqlDbType.VarChar, 40).Value = "p" + (page > 0 ? page : -1);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    Item x = Read(rd);
                    Dictionary<string, object> o = new Dictionary<string, object>();
                    int owner = x.Owner;
                    // Bildirilen özel mesajları yalnızca site yöneticisi ve buna ayrıca yetkili olan görür
                    if (x.Kind == "report" && x.Owner != me && x.Data.ContainsKey("message") && !seesMsgs) continue;
                    // Topluluk görevlisi şikâyetleri, formda bu yetkisi varsa görür
                    if (x.Kind == "report" && x.Owner != me && !viewer && !Access.May(roles, x.Community, "report")) continue;
                    // Şikâyet edeni yalnızca site yöneticisi görür
                    if (x.Kind == "report" && !admin && x.Owner != me) owner = 0;
                    o["id"] = x.Id; o["kind"] = x.Kind; o["owner"] = owner; o["community"] = x.Community; o["ref"] = x.Ref; o["status"] = x.Status;
                    o["ts"] = Api.Ms(rd.GetDateTime(8)); o["updated"] = Api.Ms(rd.GetDateTime(9)); if (x.Ends.HasValue) o["ends"] = Api.Ms(x.Ends);
                    if (x.Kind == "ad" && (x.Owner == me || viewer)) { o["views"] = rd.GetInt32(10); o["clicks"] = rd.GetInt32(11); }
                    foreach (string k in new string[] { "photo", "cover", "shot", "key", "file" })
                        if (x.Data.ContainsKey(k)) x.Data[k] = People.Src(S(x.Data, k));
                    if (x.Kind == "page")
                    {
                        List<int> eds = Editors(x);
                        if (x.Owner == me) { foreach (int id in eds) ids.Add(id); x.Data["editors"] = eds; }
                        else
                        {
                            x.Data["canEdit"] = eds.Contains(me) || (CommEdit(x) && backers.Contains(x.Owner));
                            x.Data.Remove("editors"); x.Data.Remove("commEdit");
                        }
                    }
                    if (x.Kind == "task")
                    {
                        List<object> shots = new List<object>();
                        foreach (string k in Photos(x))
                        {
                            Dictionary<string, object> ph = new Dictionary<string, object>();
                            ph["key"] = k; ph["src"] = People.Src(k);
                            shots.Add(ph);
                        }
                        x.Data["photos"] = shots;
                        if (I(x.Data, "doneBy") > 0) ids.Add(I(x.Data, "doneBy"));
                    }
                    o["data"] = x.Data;
                    if (owner > 0 && x.Kind != "page" && x.Kind != "ad") ids.Add(owner);
                    if (x.Kind == "report" && I(x.Data, "user") > 0) ids.Add(I(x.Data, "user"));
                    if (x.Kind == "training" && x.Ref.StartsWith("u")) { int ins = IdOf(x.Ref.Substring(1)); if (ins > 0) ids.Add(ins); }
                    byId[x.Id] = o; list.Add(o);
                }
        }
        using (SqlCommand cmd = new SqlCommand())
        {
            cmd.Connection = conn;
            string inRoles = mine.Count == 0 ? "1 = 0" : "i.Community IN (" + Teams.InList(cmd, "c", mine, 40) + ")";
            cmd.CommandText = "SELECT TOP 10000 l.ItemId, l.Kind, l.UserId FROM dbo.ItemLinks l JOIN dbo.Items i ON i.Id = l.ItemId WHERE l.UserId = @me " +
                "OR (i.OwnerId = @me AND l.Kind NOT IN ('save', 'follow')) OR (i.Kind = 'project' AND l.Kind = 'member') " +
                "OR (i.Kind = 'tag' AND l.Kind = 'member' AND " + inRoles + ") OR (i.Kind = 'training' AND (i.Ref = @u OR i.Ref = @p OR " + inRoles + ")) ORDER BY l.CreatedAt; " +
                "SELECT l.ItemId, l.Kind, COUNT(*) FROM dbo.ItemLinks l WHERE l.Kind IN ('apply', 'enroll', 'follow') GROUP BY l.ItemId, l.Kind";
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@u", SqlDbType.VarChar, 40).Value = "u" + me;
            cmd.Parameters.Add("@p", SqlDbType.VarChar, 40).Value = "p" + (page > 0 ? page : -1);
            using (SqlDataReader rd = cmd.ExecuteReader())
            {
                Dictionary<string, object> o;
                while (rd.Read())
                {
                    if (!byId.TryGetValue(rd.GetInt32(0), out o)) continue;
                    object l;
                    if (!o.TryGetValue("links", out l)) o["links"] = l = new Dictionary<string, List<int>>();
                    Dictionary<string, List<int>> links = (Dictionary<string, List<int>>)l;
                    if (!links.ContainsKey(rd.GetString(1))) links[rd.GetString(1)] = new List<int>();
                    links[rd.GetString(1)].Add(rd.GetInt32(2)); ids.Add(rd.GetInt32(2));
                }
                rd.NextResult();
                while (rd.Read())
                {
                    if (!byId.TryGetValue(rd.GetInt32(0), out o)) continue;
                    object c;
                    if (!o.TryGetValue("counts", out c)) o["counts"] = c = new Dictionary<string, int>();
                    ((Dictionary<string, int>)c)[rd.GetString(1)] = rd.GetInt32(2);
                }
            }
        }
        r["items"] = list;
        r["myPage"] = page;
    }

    /* ---------- oluşturma ve düzenleme ---------- */
    public static object Save(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Who w = Me(ctx, conn);
        string kind = Api.Str(d, "kind");
        Guard.Limit("item:" + w.Id, 60, 600);
        Db.Held(conn, Gate, delegate
        {
            if (Count(conn, "OwnerId = @me AND CreatedAt > DATEADD(DAY, -1, SYSUTCDATETIME())", w.Id, kind, "", "") >= (kind == "report" || kind == "project" ? 10 : PerDay))
                throw new ApiException(429, Api.Err("Bugünlük sınıra ulaştın. Yarın tekrar dene."));
            switch (kind)
            {
                case "need": SaveNeed(conn, w, d); break;
                case "pledge": SavePledge(conn, w, d); break;
                case "listing": SaveListing(conn, w, d); break;
                case "ad": SaveAd(conn, w, d); break;
                case "promo": SavePromo(conn, w, d); break;
                case "page": SavePage(conn, w, d); break;
                case "training": SaveTraining(conn, w, d); break;
                case "project": SaveProject(conn, w, d); break;
                case "magazine": SaveMagazine(conn, w, d); break;
                case "tag": SaveTag(conn, w, d); break;
                case "template": SaveTemplate(conn, w, d); break;
                case "report": SaveReport(conn, w, d); break;
                case "feedback": SaveFeedback(conn, w, d); break;
                case "doc": SaveDoc(conn, w, d); break;
                case "rating": SaveRating(conn, w, d); break;
                case "comm": SaveComm(conn, w, d); break;
                case "site": SaveSite(conn, w, d); break;
                case "task": SaveTask(conn, w, d); break;
                default: throw Bad("Geçersiz istek.");
            }
            return 0;
        });
        return Social.State(ctx, conn);
    }

    private static Dictionary<string, object> New() { return new Dictionary<string, object>(); }

    private static void Sponsor(Who w) { if (w.Page == 0) throw No("Bu işlem yalnızca sponsor hesaplarına açık."); }

    private static string Lead(Who w, Dictionary<string, object> d, string perm)
    {
        string c = Social.CommunityOf(d);
        if (!w.May(c, perm)) throw No("Topluluktaki görevinin buna yetkisi yok.");
        return c;
    }

    private static void SaveNeed(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Lead(w, d, "need");
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 3, 80, "İhtiyaç başlığı", false); x["category"] = Text(d, "category", 1, 30, "Tür", false);
        string desc = Text(d, "desc", 0, 500, "Açıklama", true);
        x["desc"] = desc.Length > 0 ? desc : x["title"];
        x["goal"] = Num(d, "goal", 1, 100000, "Hedef miktar"); x["progress"] = 0;
        DateTime until = When(d, "deadline", 366, "Son tarih");
        Social.PostFields p = Social.EventPost(d, c, "");
        p.Kind = "sponsor"; p.Text = desc.Length > 0 ? desc : (string)x["title"];
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            int id = Add(conn, tx, "need", w.Id, c, "", "open", x, until);
            Social.InsertPost(conn, tx, w.Id, p, "i" + id);
            tx.Commit();
        }
        Log(conn, w.Id, c, "Sponsor ihtiyacı yayınlandı: " + x["title"]);
    }

    private static int Pending(SqlConnection conn, int need)
    {
        int n = 0;
        using (SqlCommand cmd = new SqlCommand("SELECT Data FROM dbo.Items WHERE Kind = 'pledge' AND Status = 'pending' AND Ref = @r", conn))
        {
            cmd.Parameters.Add("@r", SqlDbType.VarChar, 40).Value = "i" + need;
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) n += I((Dictionary<string, object>)Teams.ParseAnswers(rd.GetString(0)), "amount");
        }
        return n;
    }

    private static void SavePledge(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        Sponsor(w);
        Item need = Need(conn, d, "need");
        if (need.Ends.HasValue && need.Ends.Value < DateTime.UtcNow) throw Conflict("Bu ihtiyacın süresi doldu.");
        int left = I(need.Data, "goal") - I(need.Data, "progress") - Pending(conn, need.Id);
        if (left <= 0) throw Conflict("Bekleyen desteklerle hedef doluyor; topluluğun onayını bekle.");
        Dictionary<string, object> x = New();
        x["amount"] = Num(d, "amount", 1, left, "Miktar"); x["kind"] = Pick(d, "type", PledgeKinds); x["note"] = Text(d, "note", 0, 400, "Not", true); x["page"] = w.Page;
        Add(conn, null, "pledge", w.Id, need.Community, "i" + need.Id, "pending", x, null);
        People.NoticeTeam(conn, need.Community, true, "sponsor", "“" + S(need.Data, "title") + "” ihtiyacına " + x["amount"] + " adet destek gönderdi. Teslim aldığında onayla.", "#/yonetim?tab=destekler", w.Id);
    }

    private static void SaveListing(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        Sponsor(w);
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 5, 80, "Başlık", false); x["desc"] = Text(d, "desc", 20, 600, "Açıklama", true);
        x["type"] = Pick(d, "type", JobTypes); x["mode"] = Pick(d, "mode", JobModes); x["city"] = Text(d, "city", 0, 30, "Şehir", false); x["page"] = w.Page;
        List<int> tags = new List<int>();
        foreach (object o in Seq(d, "tags"))
        {
            Item t = o is string ? Get(conn, IdOf((string)o)) : null;
            if (t != null && t.Kind == "tag" && !tags.Contains(t.Id) && tags.Count < 5) tags.Add(t.Id);
        }
        x["tags"] = tags;
        Add(conn, null, "listing", w.Id, "", "", "live", x, When(d, "deadline", 183, "Son başvuru"));
    }

    private static void SaveAd(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        Sponsor(w);
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 4, 60, "Başlık", false); x["text"] = Text(d, "text", 15, 220, "Metin", false); x["url"] = Https(d, "url");
        x["cta"] = Pick(d, "cta", AdCtas); x["scene"] = Pick(d, "scene", Scenes); x["days"] = Days(d); x["page"] = w.Page; x["note"] = "";
        if (Count(conn, "OwnerId = @me", w.Id, "ad", "", "") >= 50) throw Conflict("En fazla 50 reklamın olabilir; eskilerden birini sil.");
        Add(conn, null, "ad", w.Id, "", "", "draft", x, null);
    }

    private static void SavePromo(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string type = Api.Str(d, "type"), target = Api.Str(d, "target"), c = "", title = Text(d, "title", 0, 80, "Başlık", false);
        if (type == "event")
        {
            Social.EventInfo e = EventStore.Get(conn, target);
            foreach (string k in e.Communities) if (w.May(k, "promo")) { c = k; break; }
            if (c.Length == 0) throw No("Etkinliği yalnızca düzenleyen topluluğun lideri öne çıkarabilir.");
            if (e.Start.HasValue && e.Start.Value < DateTime.UtcNow) throw Conflict("Geçmiş etkinlik öne çıkarılamaz.");
        }
        else
        {
            type = "listing";
            Item l = Get(conn, IdOf(target));
            if (w.Page == 0 || l == null || l.Kind != "listing" || l.Owner != w.Id) throw No("Yalnızca kendi ilanını öne çıkarabilirsin.");
            if (l.Ends.HasValue && l.Ends.Value < DateTime.UtcNow) throw Conflict("Süresi dolan ilan öne çıkarılamaz.");
            target = "i" + l.Id; title = S(l.Data, "title");
        }
        if (Count(conn, "Ref = @a AND (Status = 'review' OR (Status = 'live' AND EndsAt > SYSUTCDATETIME()))", w.Id, "promo", target, "") > 0) throw Conflict("Bu içerik için zaten öne çıkarma var.");
        Dictionary<string, object> x = New();
        x["type"] = type; x["days"] = Days(d); x["title"] = title; x["page"] = w.Page;
        Add(conn, null, "promo", w.Id, c, target, "review", x, null);
        People.NoticeAdmins(conn, "request", "öne çıkarma istedi: " + title + " · " + x["days"] + " gün", "#/yonetici?tab=reklam", w.Id);
    }

    private static void SwapFile(SqlConnection conn, Item x, string field, string key, int me, int marker)
    {
        if (key.Length > 0 && (!Uploads.IsKey(key) || !Uploads.Attach(conn, null, me, key, marker))) throw Bad("Fotoğraf bulunamadı; yeniden seç.");
        string old = S(x.Data, field);
        x.Data[field] = key;
        if (old.Length > 0 && old != key) { Uploads.Remove(conn, old); Uploads.Sweep(); }
    }

    private static void SavePage(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        Item x = First(conn, "page", w.Id, null, null);
        if (x == null) throw No("Sponsor sayfan yok.");
        if (d.ContainsKey("name"))
        {
            x.Data["name"] = Text(d, "name", 2, 40, "Sayfa adı", false); x.Data["category"] = Text(d, "category", 0, 40, "Kategori", false);
            x.Data["desc"] = Text(d, "desc", 0, 400, "Açıklama", true); x.Data["city"] = Text(d, "city", 0, 30, "Şehir", false);
        }
        if (d.ContainsKey("photo")) SwapFile(conn, x, "photo", Api.Str(d, "photo"), w.Id, Uploads.OfUser);
        if (d.ContainsKey("cover")) SwapFile(conn, x, "cover", Api.Str(d, "cover"), w.Id, Uploads.OfUser);
        Put(conn, x);
    }

    private static void SaveTraining(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Social.CommunityOf(d), ins = Api.Str(d, "ins");
        bool self = ins == "u" + w.Id || (w.Page > 0 && ins == "p" + w.Page);
        int notify = 0;
        if (ins.StartsWith("p")) { Item pg = Get(conn, IdOf(ins.Substring(1))); if (pg == null || pg.Kind != "page" || pg.Status != "active") throw Bad("Geçerli bir eğitmen seç."); ins = "p" + pg.Id; notify = pg.Owner; }
        else
        {
            int id = ins.StartsWith("u") ? IdOf(ins.Substring(1)) : 0;
            Accounts.User a = id > 0 ? Accounts.ById(conn, id) : null;
            if (a == null || a.EduKind != "personel") throw Bad("Geçerli bir eğitmen seç.");
            ins = "u" + id; notify = id;
        }
        if (!w.May(c, "learn") && !self) throw No("Eğitimi topluluğun lideri, akademisyen ya da sponsor açabilir.");
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 4, 80, "Eğitim adı", false); x["desc"] = Text(d, "desc", 15, 400, "Açıklama", true);
        x["hours"] = Num(d, "hours", 1, 40, "Süre"); x["seats"] = Num(d, "seats", 1, 1000, "Kontenjan"); x["start"] = Api.Ms(When(d, "start", 366, "Tarih"));
        Add(conn, null, "training", w.Id, c, ins, self ? "published" : "pending", x, null);
        if (!self) People.Notice(conn, notify, "event", "seni eğitmen olarak gösterdi: “" + x["title"] + "”. Onaylarsan yayınlanır.", "#/egitimler?tab=onay", 0, c);
    }

    private static void SaveProject(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Api.Str(d, "community");
        if (c.Length > 0) { c = Social.CommunityOf(d); if (!Social.IsMember(conn, w.Id, c) && !w.Staff(c)) throw No("Yalnızca üyesi olduğun toplulukta proje açabilirsin."); }
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 4, 70, "Proje adı", false); x["desc"] = Text(d, "desc", 15, 500, "Açıklama", true);
        Link(conn, Add(conn, null, "project", w.Id, c, "", "open", x, null), w.Id, "member", true);
    }

    private static void SaveMagazine(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Lead(w, d, "learn");
        List<string> evs = new List<string>();
        foreach (object o in Seq(d, "events"))
        {
            string ev = o as string;
            if (ev == null || evs.Contains(ev) || evs.Count >= 30) continue;
            Social.EventInfo e = EventStore.Get(conn, ev);
            if (Array.IndexOf(e.Communities, c) >= 0 && !(e.Start.HasValue && e.Start.Value > DateTime.UtcNow)) evs.Add(ev);
        }
        if (evs.Count == 0) throw Bad("Seçtiğin toplulukla ilgili en az bir geçmiş etkinlik seç.");
        Dictionary<string, object> x = New();
        x["title"] = Text(d, "title", 3, 70, "Başlık", false); x["issue"] = Text(d, "issue", 0, 30, "Sayı", false); x["intro"] = Text(d, "intro", 20, 800, "Giriş yazısı", true); x["events"] = evs;
        if (((string)x["issue"]).Length == 0) x["issue"] = "Yeni sayı";
        Add(conn, null, "magazine", w.Id, c, "", "live", x, null);
        Log(conn, w.Id, c, "E-dergi yayınlandı: " + x["title"]);
    }

    private static void SaveTag(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string color = Api.Str(d, "color").ToUpperInvariant();
        if (!RxColor.IsMatch(color)) throw Bad("Geçerli bir renk seç.");
        if (Api.Str(d, "id").Length > 0)
        {
            Item t = Need(conn, d, "tag");
            if (!w.May(t.Community, "tags")) throw No("Etiketi yalnızca topluluğun lideri değiştirebilir.");
            t.Data["color"] = color; Put(conn, t);
            return;
        }
        string c = Lead(w, d, "tags"), name = Text(d, "name", 2, 24, "Etiket adı", false), low = name.ToLower(new CultureInfo("tr-TR"));
        if (Count(conn, "Ref = @a", w.Id, "tag", Key(low), "") > 0) throw Conflict("Bu adla bir etiket zaten var.");
        if (Count(conn, "Community = @a", w.Id, "tag", c, "") >= 40) throw Conflict("Bir toplulukta en fazla 40 etiket olabilir.");
        Dictionary<string, object> x = New();
        x["name"] = name; x["color"] = color;
        Add(conn, null, "tag", w.Id, c, Key(low), "", x, null);
        Log(conn, w.Id, c, "“" + name + "” etiketi oluşturuldu");
    }

    // Ref sütunu ASCII'dir: Türkçe harfler kod olarak yazılır (tek anlamlı karşılaştırma için)
    private static string Key(string s)
    {
        System.Text.StringBuilder b = new System.Text.StringBuilder();
        foreach (char ch in s) if (ch < 128) b.Append(ch); else b.Append('_').Append(((int)ch).ToString("x"));
        return b.Length > 40 ? b.ToString(0, 40) : b.ToString();
    }

    private static void SaveTemplate(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        Item old = Api.Str(d, "id").Length > 0 ? Need(conn, d, "template") : null;
        string c = old != null ? old.Community : Social.CommunityOf(d);
        if (!w.May(c, "event")) throw No("Şablonları yalnızca topluluğun yetkilileri kaydedebilir.");
        Dictionary<string, object> x = New();
        x["name"] = Text(d, "name", 2, 60, "Şablon adı", false);
        List<string> fields = new List<string>();
        foreach (object o in Seq(d, "fields")) if (Array.IndexOf(TemplateFields, o as string) >= 0 && !fields.Contains((string)o)) fields.Add((string)o);
        List<object> qs = new List<object>();
        foreach (object o in Seq(d, "questions"))
        {
            Dictionary<string, object> q = o as Dictionary<string, object>;
            if (q == null || qs.Count >= 15) continue;
            string label = Text(q, "label", 0, 120, "Soru", false), type = Api.Str(q, "type");
            if (label.Length == 0) continue;
            Dictionary<string, object> n = New();
            n["label"] = label; n["type"] = type == "long" || type == "choice" ? type : "text"; n["options"] = Text(q, "options", 0, 800, "Seçenekler", false); n["required"] = Api.Bool(q, "required");
            qs.Add(n);
        }
        if (fields.Count + qs.Count == 0) throw Bad("Şablona en az bir soru ya da alan ekle.");
        x["fields"] = fields; x["questions"] = qs;
        if (old != null) { old.Data = x; Put(conn, old); }
        else
        {
            if (Count(conn, "Community = @a", w.Id, "template", c, "") >= 30) throw Conflict("Bir toplulukta en fazla 30 şablon olabilir.");
            Add(conn, null, "template", w.Id, c, "", "", x, null);
        }
        Log(conn, w.Id, c, "“" + x["name"] + "” form şablonu kaydedildi");
    }

    private static void SaveReport(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string what = Api.Str(d, "what"), c = Api.Str(d, "community"), note = Text(d, "note", 0, 500, "Not", true), reason = Array.IndexOf(Reasons, Api.Str(d, "reason")) >= 0 ? Api.Str(d, "reason") : "Diğer";
        if (!Social.Communities.ContainsKey(c)) c = "";
        Dictionary<string, object> x = New();
        x["target"] = "İçerik"; x["preview"] = note; x["user"] = 0;
        if (what == "post")
        {
            int id;
            if (!int.TryParse(Api.Str(d, "target"), out id) || !Social.CanSee(conn, w.Id, id)) throw new ApiException(404, Api.Err("Gönderi bulunamadı."));
            using (SqlCommand cmd = new SqlCommand("SELECT Community, Text, UserId FROM dbo.Posts WHERE Id = @id", conn))
            {
                cmd.Parameters.AddWithValue("@id", id);
                using (SqlDataReader rd = cmd.ExecuteReader())
                    if (rd.Read())
                    {
                        c = Social.Communities.ContainsKey(rd.GetString(0)) ? rd.GetString(0) : "";
                        string t = rd.GetString(1);
                        x["target"] = "Gönderi"; x["preview"] = "“" + (t.Length > 120 ? t.Substring(0, 120) + "…" : t) + "”" + (note.Length > 0 ? " · " + note : ""); x["post"] = id; x["user"] = rd.GetInt32(2);
                    }
            }
        }
        else if (what == "message")
        {
            // Mesaj şikâyeti topluluk yetkililerine değil yalnızca site yöneticilerine gider
            long id;
            if (!long.TryParse(Api.Str(d, "target"), out id)) throw Bad("Geçersiz mesaj.");
            Chat.Reported(conn, w.Id, id, x);
            c = "";
            x["target"] = "Mesaj · " + People.NameOf(conn, (int)x["user"]);
        }
        else if (what == "user")
        {
            Accounts.User u = Accounts.ById(conn, Teams.UserOf(d));
            if (u == null) throw new ApiException(404, Api.Err("Kişi bulunamadı."));
            if (note.Length < 10) throw Bad("Ne olduğunu kısaca anlat (en az 10 karakter).");
            x["target"] = "Üye · " + u.Name; x["user"] = u.Id;
        }
        else
        {
            x["target"] = Text(d, "label", 1, 80, "Konu", false);
            if (note.Length == 0) x["preview"] = x["target"] + " bildirimi";
        }
        string shot = Api.Str(d, "shot");
        if (shot.Length > 0 && (!Uploads.IsKey(shot) || !Uploads.Attach(conn, null, w.Id, shot, Uploads.OfUser))) throw Bad("Ekran görüntüsü bulunamadı; yeniden seç.");
        x["shot"] = shot; x["reason"] = reason; x["priority"] = reason.StartsWith("Taciz") ? "Yüksek" : reason.StartsWith("Telif") || reason == "Diğer" ? "Düşük" : "Orta";
        Add(conn, null, "report", w.Id, c, "", "", x, null);
        // Kimin şikâyet ettiği topluluk yetkililerine yazılmaz
        if (c.Length > 0) People.NoticeTeam(conn, c, false, "community", "yeni şikâyet: " + x["target"] + " · " + reason, "#/yonetim?tab=moderasyon", 0);
        People.NoticeAdmins(conn, "request", "yeni şikâyet gönderdi: " + x["target"] + " · " + reason, "#/yonetici?tab=sikayet", w.Id);
    }

    private static void SaveFeedback(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Api.Str(d, "community");
        Dictionary<string, object> x = New();
        x["category"] = Array.IndexOf(FeedbackCats, Api.Str(d, "category")) >= 0 ? Api.Str(d, "category") : "Diğer";
        x["subject"] = Text(d, "subject", 3, 80, "Başlık", false); x["text"] = Text(d, "text", 10, 1500, "Mesaj", true); x["reply"] = "";
        string role; w.Roles.TryGetValue(c, out role);
        x["role"] = w.Page > 0 ? "marka" : role == "moderator" ? "moderator" : role == "advisor" ? "akademisyen" : role == null ? "uye" : "yonetici";
        Add(conn, null, "feedback", w.Id, w.Staff(c) ? c : "", "", "open", x, null);
        People.NoticeAdmins(conn, "request", "geri bildirim gönderdi: " + x["subject"], "#/yonetici?tab=geri", w.Id);
    }

    private static void SaveDoc(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        if (Count(conn, "OwnerId = @me", w.Id, "doc", "", "") >= 10) throw Conflict("En fazla 10 belge ekleyebilirsin.");
        Dictionary<string, object> x = New();
        string key = Api.Str(d, "key");
        x["title"] = Text(d, "title", 2, 60, "Başlık", false); x["cat"] = Pick(d, "cat", DocCats); x["name"] = Regex.Replace(Text(d, "name", 1, 80, "Dosya adı", false), "[\\\\/:*?\"<>|]", "_");
        x["size"] = Num(d, "size", 1, 1536 * 1024, "Dosya boyutu"); x["key"] = key;
        if (!Uploads.IsFile(key) || !Uploads.IsPdf(key) || !Uploads.Attach(conn, null, w.Id, key, Uploads.OfUser)) throw Bad("Dosya bulunamadı; yeniden seç.");
        Add(conn, null, "doc", w.Id, "", "", "", x, null);
    }

    private static void SaveRating(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string ev = Social.EventOf(d);
        Social.EventInfo e = EventStore.Get(conn, ev);
        if (e.Start.HasValue && e.Start.Value > DateTime.UtcNow) throw Conflict("Etkinlik henüz tamamlanmadı.");
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.EventRsvps WHERE EventId = @e AND UserId = @me AND Status = 'going'", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev; cmd.Parameters.AddWithValue("@me", w.Id);
            if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) throw No("Yalnızca etkinliğe katılanlar değerlendirebilir.");
        }
        Dictionary<string, object> x = New();
        x["stars"] = Num(d, "stars", 1, 5, "Puan"); x["text"] = Text(d, "text", 0, 500, "Yorum", true);
        Item old = First(conn, "rating", w.Id, null, ev);
        if (old != null) { old.Data = x; Put(conn, old); } else Add(conn, null, "rating", w.Id, "", ev, "", x, null);
    }

    private static void SaveComm(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        string c = Social.CommunityOf(d);
        if (!w.Staff(c) || ((d.ContainsKey("photo") || d.ContainsKey("cover")) && !w.May(c, "profile"))) throw No("Topluluğun görünümünü değiştirme yetkin yok.");
        Item x = First(conn, "comm", 0, c, null);
        if (x == null) x = Get(conn, Add(conn, null, "comm", 0, c, "", "", New(), null));
        if (d.ContainsKey("memberPosts"))
        {
            if (!w.May(c, "posting")) throw No("Bu ayarı yalnızca topluluğun lideri değiştirebilir.");
            x.Data["memberPosts"] = Api.Bool(d, "memberPosts");
            Log(conn, w.Id, c, "Üye paylaşımı " + (Api.Bool(d, "memberPosts") ? "açıldı" : "kapatıldı"));
        }
        if (d.ContainsKey("photo")) { SwapFile(conn, x, "photo", Api.Str(d, "photo"), w.Id, Uploads.OfCommunity); Log(conn, w.Id, c, "Logo güncellendi"); }
        if (d.ContainsKey("cover")) { SwapFile(conn, x, "cover", Api.Str(d, "cover"), w.Id, Uploads.OfCommunity); Log(conn, w.Id, c, "Kapak fotoğrafı güncellendi"); }
        Put(conn, x);
    }

    private static void SaveSite(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        if (!w.Can("pages")) throw No("Bu sayfaları düzenleme yetkin yok.");
        Item x = First(conn, "site", 0, null, null);
        if (x == null) x = Get(conn, Add(conn, null, "site", w.Id, "", "", "", New(), null));
        if (d.ContainsKey("about"))
        {
            string domain = Api.Str(d, "domain").Trim().ToLowerInvariant();
            List<string> values = new List<string>();
            foreach (object o in Seq(d, "values")) { string s = Api.Clean(o as string, 120).Replace('\n', ' '); if (s.Length > 0 && values.Count < 10) values.Add(s); }
            x.Data["about"] = Text(d, "about", 0, 1500, "Hakkımızda", true); x.Data["vision"] = Text(d, "vision", 0, 1000, "Vizyon", true); x.Data["values"] = values;
            x.Data["domain"] = domain.Length <= 60 && RxDomain.IsMatch(domain) ? domain : "";
        }
        if (d.ContainsKey("team"))
        {
            List<object> team = new List<object>();
            foreach (object o in Seq(d, "team"))
            {
                Dictionary<string, object> m = o as Dictionary<string, object>;
                if (m == null || team.Count >= 30) continue;
                Dictionary<string, object> n = New();
                n["name"] = Text(m, "name", 3, 60, "Ad", false); n["role"] = Text(m, "role", 2, 60, "Görev", false); n["bio"] = Text(m, "bio", 0, 140, "Kısa bilgi", false);
                team.Add(n);
            }
            x.Data["team"] = team;
        }
        Put(conn, x);
    }

    /* ---------- site yöneticilerinin yapılacaklar listesi ----------
       Yalnızca yöneticiler görür ve değiştirir. Durum: open · done (işaretlenip kapatıldı). */
    private const int TaskPhotos = 6;

    private static List<string> Photos(Item x)
    {
        List<string> keys = new List<string>();
        foreach (object o in Seq(x.Data, "photos")) if (o is string) keys.Add((string)o);
        return keys;
    }

    private static void SaveTask(SqlConnection conn, Who w, Dictionary<string, object> d)
    {
        if (!w.Can("task")) throw No("Yapılacaklar listesini değiştirme yetkin yok.");
        Item x = Api.Str(d, "id").Length > 0 ? Need(conn, d, "task") : null;
        string title = Text(d, "title", 2, 120, "Yapılacak iş", false), note = Text(d, "note", 0, 1000, "Not", true);
        List<string> old = x == null ? new List<string>() : Photos(x), keys = new List<string>();
        foreach (object o in Seq(d, "photos"))
        {
            string k = o as string;
            if (!Uploads.IsKey(k)) throw Bad("Geçersiz fotoğraf.");
            if (!keys.Contains(k)) keys.Add(k);
        }
        if (keys.Count > TaskPhotos) throw Bad("Bir işe en fazla " + TaskPhotos + " fotoğraf eklenebilir.");
        foreach (string k in keys) if (!old.Contains(k) && !Uploads.Attach(conn, null, w.Id, k, Uploads.OfUser)) throw Bad("Fotoğraf bulunamadı; yeniden seç.");
        Dictionary<string, object> v = x == null ? New() : x.Data;
        v["title"] = title; v["note"] = note; v["photos"] = keys;
        if (x == null)
        {
            Add(conn, null, "task", w.Id, "", "", "open", v, null);
            People.NoticeAdmins(conn, "request", "yapılacaklar listesine ekledi: " + title, "#/yonetici?tab=yapilacak", w.Id);
            return;
        }
        Put(conn, x);
        bool gone = false;
        foreach (string k in old) if (!keys.Contains(k)) { Uploads.Remove(conn, k); gone = true; }
        if (gone) Uploads.Sweep();
    }

    private static void ActTask(SqlConnection conn, Who w, Item x, string act)
    {
        if (!w.Can("task")) throw No("Yapılacaklar listesini değiştirme yetkin yok.");
        if (act != "done" && act != "open") throw Bad("Geçersiz istek.");
        if (x.Status == act) return;
        x.Status = act;
        if (act == "done") { x.Data["doneBy"] = w.Id; x.Data["doneAt"] = Api.Ms(DateTime.UtcNow); }
        else { x.Data.Remove("doneBy"); x.Data.Remove("doneAt"); }
        Put(conn, x);
        if (act == "done") People.NoticeAdmins(conn, "request", "işi tamamladı: " + S(x.Data, "title"), "#/yonetici?tab=yapilacak", w.Id);
    }

    /* ---------- site yöneticisi: başkasının paylaştığı içeriği düzenleme ----------
       Sahibi değişmez; işlem denetim kaydına yazılır ve sahibine bildirilir. */
    private static readonly Dictionary<string, string> KindNames = Names();
    private static Dictionary<string, string> Names()
    {
        Dictionary<string, string> n = new Dictionary<string, string>();
        n["need"] = "Sponsor ihtiyacı"; n["pledge"] = "Sponsor desteği"; n["listing"] = "İlan"; n["ad"] = "Reklam"; n["promo"] = "Öne çıkarma"; n["page"] = "Sponsor sayfası";
        n["training"] = "Eğitim"; n["project"] = "Proje"; n["magazine"] = "E-dergi"; n["tag"] = "Etiket"; n["template"] = "Form şablonu"; n["report"] = "Şikâyet";
        n["feedback"] = "Geri bildirim"; n["doc"] = "Belge"; n["rating"] = "Değerlendirme"; n["task"] = "Yapılacak iş";
        return n;
    }
    private static string LabelOf(Item x)
    {
        foreach (string k in new string[] { "title", "name", "subject", "target", "text" }) if (S(x.Data, k).Length > 0) return S(x.Data, k);
        return "";
    }

    // Tarih değiştirilmediyse (geçmiş olsa da) olduğu gibi kalır
    private static DateTime Keep(Dictionary<string, object> d, string k, DateTime? old, int days, string what)
    {
        if (old.HasValue && Api.Str(d, k) == Api.Ms(old).ToString(CultureInfo.InvariantCulture)) return old.Value;
        return When(d, k, days, what);
    }

    public static object AdminEdit(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Who w = Me(ctx, conn);
        if (!w.Can("content") && !w.Can("sponsor")) throw No("Bunu yalnızca site yöneticisi düzenleyebilir.");
        Db.Held(conn, Gate, delegate
        {
            Item x = Need(conn, d, null);
            if (!w.Moderates(x.Kind)) throw No("Bunu yalnızca site yöneticisi düzenleyebilir.");
            Dictionary<string, object> v = x.Data;
            switch (x.Kind)
            {
                case "need":
                {
                    string before = S(v, "desc");
                    v["title"] = Text(d, "title", 3, 80, "İhtiyaç başlığı", false); v["category"] = Text(d, "category", 1, 30, "Tür", false);
                    string desc = Text(d, "desc", 0, 500, "Açıklama", true);
                    v["desc"] = desc.Length > 0 ? desc : v["title"];
                    v["goal"] = Num(d, "goal", Math.Max(1, I(v, "progress") + Pending(conn, x.Id)), 100000, "Hedef miktar");
                    x.Ends = Keep(d, "deadline", x.Ends, 366, "Son tarih");
                    // Akıştaki gönderisi hâlâ eski açıklamayı taşıyorsa o da güncellenir
                    using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Posts SET Text = @t, EditedAt = SYSUTCDATETIME() WHERE EventId = @r AND Kind = 'sponsor' AND Text = @b AND Text <> @t", conn))
                    {
                        cmd.Parameters.Add("@t", SqlDbType.NVarChar, 2000).Value = v["desc"];
                        cmd.Parameters.Add("@b", SqlDbType.NVarChar, 2000).Value = before;
                        cmd.Parameters.Add("@r", SqlDbType.VarChar, 24).Value = "i" + x.Id;
                        cmd.ExecuteNonQuery();
                    }
                    break;
                }
                case "listing":
                    v["title"] = Text(d, "title", 5, 80, "Başlık", false); v["desc"] = Text(d, "desc", 20, 600, "Açıklama", true);
                    v["type"] = Pick(d, "type", JobTypes); v["mode"] = Pick(d, "mode", JobModes); v["city"] = Text(d, "city", 0, 30, "Şehir", false);
                    x.Ends = Keep(d, "deadline", x.Ends, 183, "Son başvuru");
                    break;
                case "ad":
                    v["title"] = Text(d, "title", 4, 60, "Başlık", false); v["text"] = Text(d, "text", 15, 220, "Metin", false); v["url"] = Https(d, "url"); v["cta"] = Pick(d, "cta", AdCtas);
                    break;
                case "training":
                {
                    object st; v.TryGetValue("start", out st);
                    DateTime? start = st == null ? (DateTime?)null : new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(st, CultureInfo.InvariantCulture));
                    v["title"] = Text(d, "title", 4, 80, "Eğitim adı", false); v["desc"] = Text(d, "desc", 15, 400, "Açıklama", true);
                    v["hours"] = Num(d, "hours", 1, 40, "Süre"); v["seats"] = Num(d, "seats", Math.Max(1, Links(conn, x.Id, "enroll")), 1000, "Kontenjan");
                    v["start"] = Api.Ms(Keep(d, "start", start, 366, "Tarih"));
                    break;
                }
                case "project":
                    v["title"] = Text(d, "title", 4, 70, "Proje adı", false); v["desc"] = Text(d, "desc", 15, 500, "Açıklama", true);
                    break;
                case "magazine":
                    v["title"] = Text(d, "title", 3, 70, "Başlık", false); v["issue"] = Text(d, "issue", 1, 30, "Sayı", false); v["intro"] = Text(d, "intro", 20, 800, "Giriş yazısı", true);
                    break;
                case "page":
                    v["name"] = Text(d, "name", 2, 40, "Sayfa adı", false); v["category"] = Text(d, "category", 0, 40, "Kategori", false);
                    v["desc"] = Text(d, "desc", 0, 400, "Açıklama", true); v["city"] = Text(d, "city", 0, 30, "Şehir", false);
                    if (Api.Bool(d, "noPhoto")) SwapFile(conn, x, "photo", "", w.Id, Uploads.OfUser);
                    if (Api.Bool(d, "noCover")) SwapFile(conn, x, "cover", "", w.Id, Uploads.OfUser);
                    break;
                case "pledge": v["note"] = Text(d, "note", 0, 400, "Not", true); break;
                case "rating": v["text"] = Text(d, "text", 0, 500, "Yorum", true); break;
                case "doc": v["title"] = Text(d, "title", 2, 60, "Başlık", false); break;
                default: throw Bad("Bu kayıt düzenlenemez.");
            }
            Put(conn, x);
            Told(conn, w, x, "düzenledi", "düzenlendi");
            return 0;
        });
        return Social.State(ctx, conn);
    }

    private static void Told(SqlConnection conn, Who w, Item x, string did, string done)
    {
        string label = LabelOf(x), name = KindNames[x.Kind];
        if (label.Length > 80) label = label.Substring(0, 80) + "…";
        Log(conn, w.Id, x.Community, name + " site yönetimi tarafından " + done + (label.Length > 0 ? ": " + label : ""));
        // Şikâyet, geri bildirim ve yapılacak iş kaydı silinince gönderene bildirim gitmez
        if (x.Owner != w.Id && x.Kind != "report" && x.Kind != "feedback" && x.Kind != "task")
            People.Notice(conn, x.Owner, "community", "Site yönetimi bir içeriğini " + did + ": " + name + (label.Length > 0 ? " · " + label : ""), "#/bildirimler", 0, "");
    }

    /* ---------- karar ve durum işlemleri ---------- */
    public static object Act(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Who w = Me(ctx, conn);
        Guard.Limit("act:" + w.Id, 120, 600);
        Db.Held(conn, Gate, delegate
        {
            Item x = Need(conn, d, null);
            string act = Api.Str(d, "act");
            switch (x.Kind)
            {
                case "pledge": ActPledge(conn, w, x, act, d); break;
                case "listing": ActListing(conn, w, x, act, d); break;
                case "ad": ActAd(conn, w, x, act, d); break;
                case "promo": ActPromo(conn, w, x, act); break;
                case "page": ActPage(conn, w, x, act, d); break;
                case "training": ActTraining(conn, w, x, act, d); break;
                case "project": ActProject(conn, w, x, act, d); break;
                case "tag": ActTag(conn, w, x, act, d); break;
                case "report": ActReport(conn, w, x, act); break;
                case "feedback": ActFeedback(conn, w, x, d); break;
                case "task": ActTask(conn, w, x, act); break;
                default: throw Bad("Geçersiz istek.");
            }
            return 0;
        });
        return Social.State(ctx, conn);
    }

    private static void ActPledge(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        Item need = Get(conn, IdOf(x.Ref));
        if (need == null) throw new ApiException(404, Api.Err("İhtiyaç silinmiş."));
        string title = S(need.Data, "title");
        if (act == "rate")
        {
            if (!w.May(x.Community, "rate")) throw No("Sponsoru yalnızca topluluğun yetkilileri puanlar.");
            if (x.Status != "approved" || x.Data.ContainsKey("rating")) throw Conflict("Bu destek puanlanamaz ya da zaten puanlandı.");
            Dictionary<string, object> r = New();
            r["stars"] = Num(d, "stars", 1, 5, "Puan"); r["text"] = Text(d, "text", 0, 300, "Yorum", true); r["ts"] = Api.Ms(DateTime.UtcNow);
            x.Data["rating"] = r; Put(conn, x);
            Log(conn, w.Id, x.Community, "Sponsor " + r["stars"] + " yıldızla puanlandı: " + title);
            People.Notice(conn, x.Owner, "sponsor", "desteğini " + r["stars"] + " yıldızla puanladı: “" + title + "”", "#/sayfa/i" + I(x.Data, "page") + "?tab=hakkinda", 0, x.Community);
            return;
        }
        if (!w.May(x.Community, "need")) throw No("Destekleri topluluğun lideri onaylar.");
        if (x.Status != "pending") throw Conflict("Bu destek zaten sonuçlanmış.");
        bool ok = act == "ok";
        x.Data["decided"] = Api.Ms(DateTime.UtcNow);
        if (ok)
        {
            int amt = Math.Max(0, Math.Min(I(x.Data, "amount"), I(need.Data, "goal") - I(need.Data, "progress")));
            x.Data["approved"] = amt; need.Data["progress"] = I(need.Data, "progress") + amt;
            Put(conn, need);
        }
        x.Status = ok ? "approved" : "rejected"; Put(conn, x);
        Log(conn, w.Id, x.Community, "Sponsor desteği " + (ok ? "onaylandı: " : "reddedildi: ") + title);
        People.Notice(conn, x.Owner, "sponsor", ok ? "desteğini teslim aldı ve onayladı: “" + title + "”" : "“" + title + "” için gönderdiğin desteği onaylamadı", "#/sponsorlar?tab=destekler", 0, x.Community);
    }

    private static void ActListing(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        if (act == "save") { Link(conn, x.Id, w.Id, "save", Api.Bool(d, "on")); return; }
        if (act != "apply") throw Bad("Geçersiz istek.");
        if (w.Page > 0) throw No("Sponsor hesabı ilana başvuramaz.");
        if (x.Ends.HasValue && x.Ends.Value < DateTime.UtcNow) throw Conflict("Bu ilanın süresi doldu.");
        if (Linked(conn, x.Id, w.Id, "apply")) return;
        Link(conn, x.Id, w.Id, "apply", true);
        People.Notice(conn, x.Owner, "sponsor", "ilanına başvurdu: “" + S(x.Data, "title") + "”", "#/ilanlar?tab=benim", w.Id, "");
    }

    private static void ActAd(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        string title = S(x.Data, "title");
        if (act == "submit" || act == "pause" || act == "resume")
        {
            if (x.Owner != w.Id || w.Page == 0) throw No("Yalnızca kendi reklamını yönetebilirsin.");
            if (act == "submit")
            {
                // Süresi biten reklam da yeniden onaya gönderilebilir
                bool ended = x.Status == "live" && x.Ends.HasValue && x.Ends.Value < DateTime.UtcNow;
                if (x.Status != "draft" && x.Status != "rejected" && !ended) throw Conflict("Bu reklam zaten onayda ya da yayında.");
                x.Status = "review"; x.Ends = null; x.Data["note"] = "";
                People.NoticeAdmins(conn, "request", "reklamı onaya gönderdi: " + title, "#/yonetici?tab=reklam", w.Id);
            }
            else if (act == "pause" && x.Status == "live") x.Status = "paused";
            else if (act == "resume" && x.Status == "paused") x.Status = "live";
            else throw Conflict("Reklamın durumu değişmiş; sayfayı yenile.");
            Put(conn, x);
            return;
        }
        if (!w.Can("ads")) throw No("Reklamları site yöneticisi onaylar.");
        if (act == "ok")
        {
            if (x.Status != "review") throw Conflict("Bu reklam onay beklemiyor.");
            x.Status = "live"; x.Ends = DateTime.UtcNow.AddDays(I(x.Data, "days")); x.Data["decided"] = Api.Ms(DateTime.UtcNow);
            People.Notice(conn, x.Owner, "sponsor", "Reklamın onaylandı ve " + I(x.Data, "days") + " gün yayında: " + title, "#/sponsorlar?tab=reklamlar", 0, "");
        }
        else if (act == "no")
        {
            if (x.Status != "review" && x.Status != "live" && x.Status != "paused") throw Conflict("Bu reklam zaten yayında değil.");
            x.Data["note"] = Text(d, "note", 5, 300, "Gerekçe", false); x.Status = "rejected"; x.Ends = null; x.Data["decided"] = Api.Ms(DateTime.UtcNow);
            People.Notice(conn, x.Owner, "sponsor", "Reklamın onaylanmadı: " + title + " · " + x.Data["note"], "#/sponsorlar?tab=reklamlar", 0, "");
        }
        else throw Bad("Geçersiz istek.");
        Put(conn, x);
    }

    private static void ActPromo(SqlConnection conn, Who w, Item x, string act)
    {
        if (!w.Can("ads")) throw No("Öne çıkarmaları site yöneticisi onaylar.");
        bool ok = act == "ok";
        if (ok ? x.Status != "review" : x.Status != "review" && x.Status != "live") throw Conflict("Bu talep zaten sonuçlanmış.");
        x.Status = ok ? "live" : "rejected"; x.Ends = ok ? DateTime.UtcNow.AddDays(I(x.Data, "days")) : (DateTime?)null; x.Data["decided"] = Api.Ms(DateTime.UtcNow);
        Put(conn, x);
        bool ev = S(x.Data, "type") == "event";
        People.Notice(conn, x.Owner, ev ? "event" : "sponsor", "Öne çıkarma talebin " + (ok ? "onaylandı" : "onaylanmadı") + ": " + S(x.Data, "title") + (ok ? " · " + I(x.Data, "days") + " gün" : ""), ev ? "#/etkinlik/" + x.Ref : "#/ilanlar?tab=benim", 0, "");
    }

    /* Sayfanın paylaşımlarını kimler düzenler: sponsor belirler (sayfanın "editors" ve "commEdit" alanları) */
    private const int MaxEditors = 10;
    private static List<string> Led(Dictionary<string, string> roles)
    {
        List<string> l = new List<string>();
        foreach (KeyValuePair<string, string> kv in roles) if (kv.Value != "moderator") l.Add(kv.Key);
        return l;
    }
    private static List<int> Editors(Item x) { List<int> l = new List<int>(); foreach (object o in Seq(x.Data, "editors")) if (o is int) l.Add((int)o); return l; }
    private static bool CommEdit(Item x) { object v; return x.Data.TryGetValue("commEdit", out v) && v is bool && (bool)v; }

    // me, owner'ın sayfasının paylaşımlarını düzenleyebilir mi (sahibi sayılmaz)
    public static bool PageEditor(SqlConnection conn, int me, int owner)
    {
        Item x = First(conn, "page", owner, null, null);
        if (x == null || x.Status != "active") return false;
        if (Editors(x).Contains(me)) return true;
        List<string> led = CommEdit(x) ? Led(Teams.RolesOf(conn, me)) : new List<string>();
        if (led.Count == 0) return false;
        using (SqlCommand cmd = new SqlCommand())
        {
            cmd.Connection = conn;
            cmd.CommandText = "SELECT COUNT(*) FROM dbo.Items WHERE Kind = 'pledge' AND Status = 'approved' AND OwnerId = @o AND Community IN (" + Teams.InList(cmd, "c", led, 40) + ")";
            cmd.Parameters.AddWithValue("@o", owner);
            return Convert.ToInt32(cmd.ExecuteScalar()) > 0;
        }
    }

    private static void SetEditors(SqlConnection conn, Who w, Item x, Dictionary<string, object> d)
    {
        if (x.Owner != w.Id) throw No("Bunu yalnızca sayfanın sahibi değiştirebilir.");
        List<int> l = Editors(x);
        int told = 0;
        if (d.ContainsKey("comm")) x.Data["commEdit"] = Api.Bool(d, "comm");
        else if (d.ContainsKey("remove")) l.Remove(I(d, "remove"));
        else
        {
            using (SqlCommand cmd = new SqlCommand("SELECT Id FROM dbo.Users WHERE Username = @n", conn))
            {
                cmd.Parameters.Add("@n", SqlDbType.NVarChar, 40).Value = Api.Clean(Api.Str(d, "username"), 40).TrimStart('@');
                object v = cmd.ExecuteScalar();
                if (v == null) throw new ApiException(404, Api.Err("Bu kullanıcı adıyla üye bulunamadı."));
                told = (int)v;
            }
            if (told == w.Id) throw Bad("Sayfanın sahibi zaten sensin.");
            if (l.Contains(told)) throw Conflict("Bu kişi zaten listede.");
            if (l.Count >= MaxEditors) throw Conflict("En fazla " + MaxEditors + " kişi görevlendirebilirsin.");
            l.Add(told);
        }
        x.Data["editors"] = l;
        Put(conn, x);
        if (told > 0) People.Notice(conn, told, "sponsor", "seni sayfasının paylaşımlarını düzenlemekle görevlendirdi.", "#/sayfa/i" + x.Id, w.Id, "");
    }

    private static void ActPage(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        if (act == "editors") { SetEditors(conn, w, x, d); return; }
        if (act == "follow") { if (x.Status == "active") Link(conn, x.Id, w.Id, "follow", Api.Bool(d, "on")); return; }
        if (!w.Can("sponsor")) throw No("Sponsor sayfalarını site yöneticisi yönetir.");
        if (act != "open" && act != "close") throw Bad("Geçersiz istek.");
        x.Status = act == "open" ? "active" : "closed"; Put(conn, x);
        if (act == "close")
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Items SET Status = 'rejected', EndsAt = NULL WHERE OwnerId = @o AND Kind IN ('ad', 'promo') AND Status IN ('live', 'review', 'paused')", conn))
            {
                cmd.Parameters.AddWithValue("@o", x.Owner);
                cmd.ExecuteNonQuery();
            }
    }

    private static bool Instructs(Who w, Item x) { return x.Ref == "u" + w.Id || (w.Page > 0 && x.Ref == "p" + w.Page); }

    private static void ActTraining(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        string title = S(x.Data, "title");
        if (act == "enroll")
        {
            bool on = Api.Bool(d, "on");
            object start; x.Data.TryGetValue("start", out start);
            if (x.Status != "published" || Convert.ToInt64(start, CultureInfo.InvariantCulture) < Api.Ms(DateTime.UtcNow)) throw Conflict("Bu eğitimin kaydı kapalı.");
            if (on && !Linked(conn, x.Id, w.Id, "enroll") && Links(conn, x.Id, "enroll") >= I(x.Data, "seats")) throw Conflict("Kontenjan dolu.");
            Link(conn, x.Id, w.Id, "enroll", on);
            return;
        }
        if (!Instructs(w, x)) throw No("Eğitimi yalnızca eğitmeni onaylayabilir.");
        if (x.Status != "pending") throw Conflict("Bu eğitim zaten sonuçlanmış.");
        bool ok = act == "ok";
        x.Status = ok ? "published" : "declined"; Put(conn, x);
        People.Notice(conn, x.Owner, "event", "“" + title + "” eğitimini " + (ok ? "onayladı; eğitim yayında" : "vermeyi reddetti"), "#/egitimler?tab=acilan", w.Id, "");
    }

    private static void ActProject(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        string title = S(x.Data, "title"), link = "#/proje/i" + x.Id;
        if (act == "join")
        {
            if (Linked(conn, x.Id, w.Id, "member")) return;
            bool on = Api.Bool(d, "on");
            if (on && People.Blocked(conn, w.Id, x.Owner)) throw No("Bu projeye katılamazsın.");
            Link(conn, x.Id, w.Id, "request", on);
            if (on) People.NoticeOnce(conn, x.Owner, "request", "projene katılmak istiyor: “" + title + "”", link, w.Id);
            return;
        }
        if (act == "leave")
        {
            if (x.Owner == w.Id) throw Conflict("Proje lideri ayrılamaz; projeyi kapatabilir.");
            Link(conn, x.Id, w.Id, "member", false);
            return;
        }
        if (x.Owner != w.Id) throw No("Bunu yalnızca proje lideri yapabilir.");
        int user = Teams.UserOf(d);
        if (act == "kick") { if (user != x.Owner) Link(conn, x.Id, user, "member", false); return; }
        if (act != "ok" && act != "no") throw Bad("Geçersiz istek.");
        if (!Linked(conn, x.Id, user, "request")) throw Conflict("İstek geri çekilmiş.");
        if (act == "ok" && Links(conn, x.Id, "member") >= 100) throw Conflict("Bir projede en fazla 100 kişi olabilir.");
        Link(conn, x.Id, user, "request", false);
        if (act == "ok") { Link(conn, x.Id, user, "member", true); People.Notice(conn, user, "request", "seni projeye ekledi: “" + title + "”", link, w.Id, ""); }
    }

    private static void ActTag(SqlConnection conn, Who w, Item x, string act, Dictionary<string, object> d)
    {
        if (act == "follow") { Link(conn, x.Id, w.Id, "follow", Api.Bool(d, "on")); return; }
        if (act != "assign") throw Bad("Geçersiz istek.");
        int user = Teams.UserOf(d);
        bool on = Api.Bool(d, "on");
        if (!w.May(x.Community, "tags")) throw No("Etiketleri topluluğun lideri atar.");
        if (on && !Social.IsMember(conn, user, x.Community)) throw Conflict("Etiket yalnızca topluluğun üyesine atanabilir.");
        if (on)
            using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.ItemLinks l JOIN dbo.Items i ON i.Id = l.ItemId WHERE l.UserId = @u AND l.Kind = 'member' AND i.Kind = 'tag'", conn))
            {
                cmd.Parameters.AddWithValue("@u", user);
                if (Convert.ToInt32(cmd.ExecuteScalar()) >= 8) throw Conflict("Bir üyeye en fazla 8 etiket atanabilir.");
            }
        Link(conn, x.Id, user, "member", on);
    }

    private static void ActReport(SqlConnection conn, Who w, Item x, string act)
    {
        // Bildirilen özel mesaj ayrı bir yetkidir (messages); kimse kendisi hakkındaki şikâyeti site yetkisiyle kapatamaz
        bool site = w.Admin || (w.Can(x.Data.ContainsKey("message") ? "messages" : "report") && I(x.Data, "user") != w.Id);
        if (!site && !w.May(x.Community, "report")) throw No("Şikâyetleri topluluğun yetkilileri inceler.");
        if (Array.IndexOf(Verdicts, act) < 0) throw Bad("Geçersiz karar.");
        // Durum sütunu ASCII ve kısa: karar metni Data'da
        x.Status = "done"; x.Data["verdict"] = act;
        // Site yönetimi "Kaldır" derse şikâyet edilen gönderi ya da mesaj da silinir
        if (site && act == "Kaldırıldı")
        {
            object m;
            if (I(x.Data, "post") > 0) { try { Social.RemovePost(conn, w.Id, I(x.Data, "post"), true); } catch (ApiException ex) { if (ex.Status != 404) throw; } }
            else if (x.Data.TryGetValue("msg", out m) && m != null)
            {
                Chat.Remove(conn, Convert.ToInt64(m, CultureInfo.InvariantCulture));
                x.Data["file"] = "";
                People.Notice(conn, I(x.Data, "user"), "community", "Site yönetimi şikâyet üzerine bir mesajını kaldırdı.", "#/sss", 0, "");
            }
        }
        Put(conn, x);
        Log(conn, w.Id, x.Community, S(x.Data, "target") + ": " + act.ToLower(new CultureInfo("tr-TR")) + " (" + S(x.Data, "reason") + ")");
        if (act == "Uyarı verildi" && I(x.Data, "user") > 0) People.Notice(conn, I(x.Data, "user"), "community", "Bir paylaşımın ya da davranışın şikâyet edildi. Topluluk kurallarına uyman rica olunur.", "#/sss", 0, x.Community);
        People.Notice(conn, x.Owner, "community", "Şikâyetin incelendi: " + S(x.Data, "target") + " · " + act.ToLower(new CultureInfo("tr-TR")), "#/bildirimler", 0, "");
    }

    private static void ActFeedback(SqlConnection conn, Who w, Item x, Dictionary<string, object> d)
    {
        if (!w.Can("feedback")) throw No("Geri bildirimleri site yöneticisi yanıtlar.");
        string reply = Text(d, "reply", 0, 1500, "Yanıt", true);
        bool isNew = reply.Length > 0 && reply != S(x.Data, "reply");
        x.Status = Pick(d, "status", FeedbackStates); x.Data["reply"] = reply; Put(conn, x);
        People.Notice(conn, x.Owner, "request", isNew ? "Site yönetimi geri bildirimine yanıt verdi: " + S(x.Data, "subject") : "Geri bildiriminin durumu güncellendi: " + S(x.Data, "subject"), "#/yonetim?tab=geribildirim", 0, "");
    }

    /* ---------- silme ---------- */
    public static object Delete(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Who w = Me(ctx, conn);
        Db.Held(conn, Gate, delegate
        {
            Item x = Need(conn, d, null);
            bool ok;
            switch (x.Kind)
            {
                case "need": case "tag": case "magazine": case "training": ok = w.May(x.Community, x.Kind == "need" ? "need" : x.Kind == "tag" ? "tags" : "learn") || (x.Kind == "training" && x.Owner == w.Id); break;
                case "template": ok = w.May(x.Community, "event"); break;
                case "listing": ok = x.Owner == w.Id || w.Admin; break;
                case "project": ok = x.Owner == w.Id || w.Admin; break;
                case "ad": ok = x.Owner == w.Id && x.Status != "review"; break;
                case "pledge": ok = x.Owner == w.Id && x.Status == "pending"; break;
                case "doc": ok = x.Owner == w.Id; break;
                default: ok = false; break;
            }
            // Site yöneticisi paylaşılan her kaydı, yetkili kendi alanındakini silebilir; denetim kayıtları, sayfa ve site ayarları silinmez
            bool byAdmin = w.Moderates(x.Kind) && x.Owner != w.Id && KindNames.ContainsKey(x.Kind) && x.Kind != "page";
            ok = ok || byAdmin || (x.Kind == "task" && w.Can("task")) || (w.Admin && (x.Kind == "report" || x.Kind == "feedback" || x.Kind == "rating" || x.Kind == "promo"));
            if (!ok) throw No("Bunu silemezsin.");
            // Onaylanmış destek silinince karşılanan miktardan da düşülür
            Item need = x.Kind == "pledge" && x.Status == "approved" ? Get(conn, IdOf(x.Ref)) : null;
            if (need != null) { need.Data["progress"] = Math.Max(0, I(need.Data, "progress") - I(x.Data, "approved")); Put(conn, need); }
            using (SqlTransaction tx = conn.BeginTransaction())
            {
                using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.Items WHERE Id = @id; DELETE FROM dbo.Items WHERE Ref = @r AND Kind IN ('pledge', 'promo');" +
                    (x.Kind == "need" ? " " + Uploads.MarkSql + " WHERE DeletedAt IS NULL AND PostId IN (SELECT Id FROM dbo.Posts WHERE EventId = @r AND Kind = 'sponsor'); DELETE FROM dbo.Posts WHERE EventId = @r AND Kind = 'sponsor';" : "") +
                    (x.Kind == "project" ? " DELETE FROM dbo.Messages WHERE Conv = @p; DELETE FROM dbo.ConvReads WHERE Conv = @p;" : ""), conn, tx))
                {
                    cmd.Parameters.AddWithValue("@id", x.Id);
                    cmd.Parameters.Add("@r", SqlDbType.VarChar, 40).Value = "i" + x.Id;
                    cmd.Parameters.Add("@p", SqlDbType.VarChar, 40).Value = "p:" + x.Id;
                    cmd.ExecuteNonQuery();
                }
                tx.Commit();
            }
            if (x.Kind == "doc") Uploads.Remove(conn, S(x.Data, "key"));
            if (x.Kind == "report" && S(x.Data, "shot").Length > 0) Uploads.Remove(conn, S(x.Data, "shot"));
            if (x.Kind == "task") foreach (string k in Photos(x)) Uploads.Remove(conn, k);
            if (x.Kind == "doc" || x.Kind == "need" || x.Kind == "report" || x.Kind == "task") Uploads.Sweep();
            if (byAdmin) Told(conn, w, x, "kaldırdı", "silindi");
            else if (x.Community.Length > 0) Log(conn, w.Id, x.Community, "Silindi: " + (S(x.Data, "title") + S(x.Data, "name")));
            return 0;
        });
        return Social.State(ctx, conn);
    }

    /* ---------- reklam sayacı: kişi başına saatte bir gösterim, bir tıklama ---------- */
    public static object AdHit(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        bool click = Api.Bool(d, "click");
        int n = 0;
        foreach (object o in Seq(d, "ids"))
        {
            int id = o is string ? IdOf((string)o) : 0;
            if (id <= 0 || ++n > 20) continue;
            try { Guard.Limit("ad:" + (click ? "c" : "v") + id + ":" + me, 1, 3600); }
            catch (ApiException) { continue; }
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Items SET " + (click ? "Clicks = Clicks + 1" : "Views = Views + 1") + " WHERE Id = @id AND Kind = 'ad' AND Status = 'live' AND EndsAt > SYSUTCDATETIME() AND OwnerId <> @me", conn))
            {
                cmd.Parameters.AddWithValue("@id", id); cmd.Parameters.AddWithValue("@me", me);
                cmd.ExecuteNonQuery();
            }
        }
        return People.Ok();
    }

    /* ---------- site yöneticisi: sponsor hesabı aç ---------- */
    public static object SponsorAdd(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Who w = Me(ctx, conn);
        if (!w.Can("sponsor")) throw No("Sponsor hesabını yalnızca site yöneticisi açar.");
        Guard.Limit("sponsor:" + w.Id, 30, 3600);
        string email = Api.Str(d, "email").Trim().ToLowerInvariant();
        if (email.Length > 254 || !Regex.IsMatch(email, @"\A[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+\z")) throw Bad("Geçerli bir e-posta yaz.");
        string local;
        if (Accounts.EduKindOf(email, out local) != null) throw Bad("Sponsor için okul e-postası değil, şirket e-postası yaz.");
        Dictionary<string, object> x = New();
        x["name"] = Text(d, "name", 2, 40, "Sayfa adı", false); x["category"] = Text(d, "category", 0, 40, "Kategori", false); x["desc"] = ""; x["city"] = ""; x["photo"] = ""; x["cover"] = "";
        using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Users WHERE Email = @e", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = email;
            if (Convert.ToInt32(cmd.ExecuteScalar()) > 0) throw Conflict("Bu e-postayla zaten bir hesap var.");
        }
        int user = Accounts.CreateSponsor(conn, email, (string)x["name"], FreeName(conn, (string)x["name"]));
        Add(conn, null, "page", user, "", "", "active", x, null);
        bool mailed = false;
        if (Mail.Configured)
            try
            {
                Mail.Send(email, "Ustaworld sponsor hesabın açıldı",
                    "Merhaba,\n\n" + x["name"] + " adına Ustaworld'de sponsor hesabı açıldı.\n\nŞifreni belirlemek için:\n1. ustaworld.net adresinde Giriş yap sayfasını aç.\n2. \"Şifremi unuttum\" bağlantısına bas ve bu e-posta adresini yaz.\n3. Gelen kodla yeni şifreni belirle.\n\nBu hesabı sen istemediysen bu e-postayı yok sayabilirsin.");
                mailed = true;
            }
            catch (ApiException) { /* hesap açıldı; davet elle iletilebilir */ }
        Dictionary<string, object> r = (Dictionary<string, object>)Social.State(ctx, conn);
        r["mailed"] = mailed;
        return r;
    }

    // Sayfa adından boşta olan kullanıcı adı
    private static string FreeName(SqlConnection conn, string name)
    {
        string s = name.ToLower(new CultureInfo("tr-TR")).Replace('ı', 'i').Replace('ğ', 'g').Replace('ü', 'u').Replace('ş', 's').Replace('ö', 'o').Replace('ç', 'c');
        s = Regex.Replace(s, "[^a-z0-9]", "");
        if (s.Length > 14) s = s.Substring(0, 14);
        if (s.Length < 3 || Teams.IsReserved(s)) s = "sponsor" + (s.Length > 7 ? "" : s);
        for (int i = 0; i < 1000; i++)
        {
            string t = i == 0 ? s : s + (i + 1);
            using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Users WHERE Username = @u", conn))
            {
                cmd.Parameters.Add("@u", SqlDbType.VarChar, 20).Value = t;
                if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) return t;
            }
        }
        throw Conflict("Kullanıcı adı üretilemedi.");
    }
}
