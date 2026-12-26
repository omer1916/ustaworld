// Ustaworld · sitede oluşturulan etkinlikler (dbo.Events) ve hazır etkinlik kataloğu (Social.Events)
// Etkinliği düzenleyen her toplulukta görevli olan (danışman, lider, moderatör) hesap oluşturabilir.
// Sitede oluşturulan etkinliğin kimliği "v" + Id'dir; kayıtlar (dbo.EventRsvps) hazır etkinliklerle aynı kuralla işler.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class EventStore
{
    private const int PerDay = 20;
    private const int ListSize = 200;
    private const int SocialMax = 4;
    private const int MaxCapacity = 100000;
    private static readonly Regex RxId = new Regex(@"\Av[0-9]{1,9}\z");
    private static readonly string[] FormFields = { "phone", "studentNo", "dept" };

    /* ---------- tek etkinlik ---------- */
    public static int IdOf(string ev) { return RxId.IsMatch(ev) ? int.Parse(ev.Substring(1)) : 0; }

    // Hazır ya da sitede oluşturulmuş etkinlik; yoksa 404
    public static Social.EventInfo Get(SqlConnection conn, string ev)
    {
        Social.EventInfo info;
        if (Social.Events.TryGetValue(ev, out info)) return info;
        int id = IdOf(ev);
        if (id > 0)
            using (SqlCommand cmd = new SqlCommand("SELECT Communities, Capacity, MembersOnly, StartAt, UserId FROM dbo.Events WHERE Id = @id", conn))
            {
                cmd.Parameters.AddWithValue("@id", id);
                using (SqlDataReader rd = cmd.ExecuteReader())
                    if (rd.Read())
                    {
                        info = new Social.EventInfo(rd.GetInt32(1), rd.GetBoolean(2), rd.GetString(0).Split('|'));
                        info.Start = rd.GetDateTime(3); info.Creator = rd.GetInt32(4);
                        return info;
                    }
            }
        throw new ApiException(404, Api.Err("Etkinlik bulunamadı; silinmiş olabilir."));
    }

    // Düzenleyen topluluklardan birinde bu yetkisi var mı
    private static bool May(Dictionary<string, string> roles, Social.EventInfo info, string perm)
    {
        foreach (string c in info.Communities) if (Access.May(roles, c, perm)) return true;
        return false;
    }

    /* ---------- etkinlik ekibi (dbo.EventStaff) ----------
       lead: etkinliği düzenler, kayıtları onaylar, etkinlik moderatörü seçer · mod: kayıtları görür ve onaylar.
       Yalnızca o etkinlikte geçerlidir; kişi düzenleyen toplulukların üyeliğinden çıkınca görevi de geçmez. */
    private const int StaffMax = 10;

    private static bool MemberOfAny(SqlConnection conn, int user, Social.EventInfo info)
    {
        foreach (string c in info.Communities) if (Social.IsMember(conn, user, c)) return true;
        return false;
    }

    private static string StaffRow(SqlConnection conn, int user, string ev)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT Role FROM dbo.EventStaff WHERE EventId = @e AND UserId = @u", conn))
        {
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev; cmd.Parameters.AddWithValue("@u", user);
            return (cmd.ExecuteScalar() as string) ?? "";
        }
    }

    // "lead", "mod" ya da görevi yoksa ""
    public static string StaffRole(SqlConnection conn, int user, string ev, Social.EventInfo info)
    {
        string r = StaffRow(conn, user, ev);
        return r.Length > 0 && MemberOfAny(conn, user, info) ? r : "";
    }

    // { event, username, role: lead | mod } atar, { event, user, role: "" } görevden alır
    public static object StaffSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Guard.Limit("event-staff:" + me, 60, 3600);
        string ev = Social.EventOf(d), role = Api.Str(d, "role");
        if (role != "" && role != "lead" && role != "mod") throw new ApiException(400, Api.Err("Geçersiz görev."));
        Social.EventInfo info = Get(conn, ev);
        bool full = May(Teams.RolesOf(conn, me), info, "event"), lead = full || StaffRole(conn, me, ev, info) == "lead";
        int user = 0;
        if (role == "")
        {
            user = Teams.UserOf(d);
            if (!lead && user != me) throw new ApiException(403, Api.Err("Etkinlik ekibini değiştirme yetkin yok."));
        }
        else
        {
            if (!lead) throw new ApiException(403, Api.Err("Etkinlik ekibini değiştirme yetkin yok."));
            using (SqlCommand cmd = new SqlCommand("SELECT Id FROM dbo.Users WHERE Username = @n", conn))
            {
                cmd.Parameters.Add("@n", SqlDbType.NVarChar, 40).Value = Api.Clean(Api.Str(d, "username"), 40).TrimStart('@');
                object v = cmd.ExecuteScalar();
                if (v == null || !MemberOfAny(conn, (int)v, info)) throw new ApiException(404, Api.Err("Düzenleyen topluluğun üyeleri arasında bu kullanıcı adı yok."));
                user = (int)v;
            }
        }
        string old = StaffRow(conn, user, ev);
        if (!full && user != me && (role == "lead" || old == "lead")) throw new ApiException(403, Api.Err("Etkinlik liderini topluluğun yetkilileri belirler."));
        if (!full && user == me && role != "") throw new ApiException(403, Api.Err("Kendi görevini değiştiremezsin."));
        if (old == role) return Social.State(ctx, conn);
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            Db.Lock(conn, tx, "uw-event-staff:" + ev);
            using (SqlCommand cmd = new SqlCommand(role == ""
                ? "DELETE FROM dbo.EventStaff WHERE EventId = @e AND UserId = @u; SELECT 1"
                : "UPDATE dbo.EventStaff SET Role = @r WHERE EventId = @e AND UserId = @u; IF @@ROWCOUNT > 0 SELECT 1 ELSE IF (SELECT COUNT(*) FROM dbo.EventStaff WHERE EventId = @e) >= " + StaffMax +
                  " SELECT 0 ELSE BEGIN INSERT INTO dbo.EventStaff (EventId, UserId, Role) VALUES (@e, @u, @r); SELECT 1 END", conn, tx))
            {
                cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = ev; cmd.Parameters.AddWithValue("@u", user);
                cmd.Parameters.Add("@r", SqlDbType.VarChar, 8).Value = role;
                if (Convert.ToInt32(cmd.ExecuteScalar()) == 0) throw new ApiException(409, Api.Err("Bir etkinliğin ekibinde en fazla " + StaffMax + " kişi olabilir."));
            }
            tx.Commit();
        }
        string title = IdOf(ev) > 0 ? TitleOf(conn, IdOf(ev)) : "", what = role == "lead" ? "etkinlik lideri" : "etkinlik moderatörü";
        if (user != me) People.Notice(conn, user, "event", role == "" ? "Etkinlik ekibindeki görevin sona erdi." : "Bir etkinliğin ekibine alındın: " + what + ".", "#/etkinlik/" + ev, 0, "");
        foreach (string c in info.Communities)
            global::Items.Log(conn, me, c, People.NameOf(conn, user) + (role == "" ? " etkinlik ekibinden çıkarıldı" : " " + what + " oldu") + (title.Length > 0 ? ": “" + title + "”" : ""));
        return Social.State(ctx, conn);
    }

    // Denetim kaydı: düzenleyen her topluluğun yetkilileri ve site yöneticisi görür
    private static void Audit(SqlConnection conn, int me, IEnumerable<string> communities, string title, string what)
    {
        foreach (string c in communities) global::Items.Log(conn, me, c, "“" + title + "” etkinliği " + what);
    }

    private static string TitleOf(SqlConnection conn, int id)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT Title FROM dbo.Events WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            return (cmd.ExecuteScalar() as string) ?? "";
        }
    }

    // Değiştirilecek etkinlik: sitede oluşturulmuş olmalı ve kişi düzenleyen topluluklardan birinde görevli olmalı
    private static int Editable(SqlConnection conn, int me, Dictionary<string, object> d, bool delete)
    {
        string ev = Api.Str(d, "event");
        if (IdOf(ev) == 0) throw new ApiException(400, Api.Err("Bu etkinlik siteden değiştirilemiyor."));
        Social.EventInfo info = Get(conn, ev);
        Dictionary<string, string> roles = Teams.RolesOf(conn, me);
        if (Teams.Can(conn, me, "content")) return IdOf(ev);   // site yöneticisi ve içerik yetkilisi
        if (delete && May(roles, info, "eventdel")) return IdOf(ev);
        if (!May(roles, info, "event") && !(StaffRole(conn, me, ev, info) == "lead" && !delete)) throw new ApiException(403, Api.Err("Etkinliği yalnızca düzenleyen topluluğun yetkilileri değiştirebilir."));
        if (delete && info.Creator != me) throw new ApiException(403, Api.Err("Etkinliği yalnızca oluşturan kişi ya da topluluğun lideri silebilir."));
        return IdOf(ev);
    }

    /* ---------- state yanıtı ---------- */
    // Yaklaşan etkinlikler ve son bir yılın geçmişi. managed: kayıtlarını görebildiği etkinliklerin kimlikleri
    public static List<object> List(SqlConnection conn, int me, Dictionary<string, string> roles, List<string> managed)
    {
        List<object> list = new List<object>();
        using (SqlCommand cmd = new SqlCommand(
            "SELECT TOP (" + ListSize + ") e.Id, e.UserId, e.Communities, e.Title, e.Descr, e.Location, e.Link, e.StartAt, e.Capacity, e.MembersOnly, e.Form, e.Social, " +
            "CASE WHEN EXISTS (SELECT 1 FROM dbo.Uploads u WHERE u.ObjectKey = e.Cover AND u.DeletedAt IS NULL) THEN e.Cover ELSE '' END " +
            "FROM dbo.Events e WHERE e.StartAt > DATEADD(YEAR, -1, SYSUTCDATETIME()) ORDER BY e.StartAt DESC", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                Dictionary<string, object> e = new Dictionary<string, object>();
                string id = "v" + rd.GetInt32(0);
                string[] comms = rd.GetString(2).Split('|');
                e["id"] = id; e["mine"] = rd.GetInt32(1) == me; e["communities"] = comms; e["title"] = rd.GetString(3); e["desc"] = rd.GetString(4);
                e["location"] = rd.GetString(5); e["link"] = rd.GetString(6); e["start"] = Api.Ms(rd.GetDateTime(7));
                e["capacity"] = rd.GetInt32(8); e["membersOnly"] = rd.GetBoolean(9);
                e["form"] = rd.GetString(10).Length == 0 ? null : Teams.ParseAnswers(rd.GetString(10));
                e["social"] = ReadSocial(rd.GetString(11));
                e["cover"] = rd.GetString(12).Length == 0 ? "" : R2.PublicUrl(rd.GetString(12));
                list.Add(e);
                foreach (string c in comms) if (Access.May(roles, c, "regs")) { managed.Add(id); break; }
            }
        return list;
    }

    private static List<Dictionary<string, object>> ReadSocial(string s)
    {
        if (string.IsNullOrEmpty(s)) return new List<Dictionary<string, object>>();
        try { return new JavaScriptSerializer().Deserialize<List<Dictionary<string, object>>>(s) ?? new List<Dictionary<string, object>>(); }
        catch (Exception) { return new List<Dictionary<string, object>>(); }
    }

    /* ---------- alanların denetimi ---------- */
    private static string HttpsUrl(string s, string what)
    {
        s = Api.Clean(s, 400);
        if (s.Length == 0) return "";
        Uri u;
        if (s.Length > 300 || !Uri.TryCreate(s, UriKind.Absolute, out u) || u.Scheme != "https" || !u.Host.Contains(".") || u.UserInfo.Length > 0)
            throw new ApiException(400, Api.Err(what + " https:// ile başlayan geçerli bir adres olmalı."));
        return s;
    }

    private sealed class Fields
    {
        public string Title, Descr, Location, Link; public DateTime Start; public int Capacity; public bool MembersOnly;
    }

    private static Fields ReadFields(Dictionary<string, object> d)
    {
        Fields f = new Fields();
        f.Title = Api.Clean(Api.Str(d, "title"), 80).Replace('\n', ' ');
        if (f.Title.Length < 3) throw new ApiException(400, Api.Err("Etkinlik adı en az 3 karakter olmalı."));
        f.Descr = Api.Clean(Api.Str(d, "desc"), 2000);
        f.Location = Api.Clean(Api.Str(d, "location"), 80).Replace('\n', ' ');
        f.Link = HttpsUrl(Api.Str(d, "link"), "Bağlantı");
        if (f.Location.Length == 0 && f.Link.Length == 0) throw new ApiException(400, Api.Err("Konum ya da bağlantıdan en az birini yaz."));
        long ms;
        if (!long.TryParse(Api.Str(d, "start"), out ms) || ms < 0 || ms > 7258118400000L) throw new ApiException(400, Api.Err("Geçerli bir tarih seç."));
        f.Start = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms);
        if (f.Start > DateTime.UtcNow.AddYears(2)) throw new ApiException(400, Api.Err("Etkinlik en fazla iki yıl sonrası için oluşturulabilir."));
        string cap = Api.Str(d, "capacity");
        if (cap.Length > 0 && (!int.TryParse(cap, out f.Capacity) || f.Capacity < 0 || f.Capacity > MaxCapacity)) throw new ApiException(400, Api.Err("Kontenjan 1 ile 100.000 arasında olmalı."));
        f.MembersOnly = Api.Bool(d, "membersOnly");
        return f;
    }

    private static void AddFields(SqlCommand cmd, Fields f)
    {
        cmd.Parameters.Add("@t", SqlDbType.NVarChar, 80).Value = f.Title;
        cmd.Parameters.Add("@d", SqlDbType.NVarChar, 2000).Value = f.Descr;
        cmd.Parameters.Add("@l", SqlDbType.NVarChar, 80).Value = f.Location;
        cmd.Parameters.Add("@u", SqlDbType.NVarChar, 300).Value = f.Link;
        cmd.Parameters.Add("@s", SqlDbType.DateTime2).Value = f.Start;
        cmd.Parameters.Add("@cap", SqlDbType.Int).Value = f.Capacity;
        cmd.Parameters.Add("@mo", SqlDbType.Bit).Value = f.MembersOnly;
    }

    private static List<object> Items(object v)
    {
        List<object> l = new List<object>();
        IEnumerable e = v as IEnumerable;
        if (e != null && !(v is string) && !(v is IDictionary)) foreach (object o in e) l.Add(o);
        return l;
    }

    // Kayıt formu yalnızca bilinen alanlarla yeniden kurulur; fazladan gelen hiçbir şey saklanmaz
    private static string ReadForm(Dictionary<string, object> d)
    {
        object v;
        if (!d.TryGetValue("form", out v) || v == null) return "";
        Dictionary<string, object> src = v as Dictionary<string, object>;
        if (src == null) throw new ApiException(400, Api.Err("Geçersiz kayıt formu."));
        object x;
        List<string> fields = new List<string>();
        if (src.TryGetValue("fields", out x)) foreach (object o in Items(x)) { string k = o as string; if (Array.IndexOf(FormFields, k) >= 0 && !fields.Contains(k)) fields.Add(k); }
        List<object> questions = new List<object>();
        if (src.TryGetValue("questions", out x))
            foreach (object o in Items(x))
            {
                Dictionary<string, object> q = o as Dictionary<string, object>;
                if (q == null) throw new ApiException(400, Api.Err("Geçersiz kayıt formu."));
                if (questions.Count >= 15) throw new ApiException(400, Api.Err("Formda en fazla 15 soru olabilir."));
                string label = Api.Clean(Api.Str(q, "label"), 120).Replace('\n', ' ');
                if (label.Length == 0) continue;
                string type = Api.Str(q, "type");
                if (type != "long" && type != "choice") type = "text";
                Dictionary<string, object> clean = new Dictionary<string, object>();
                clean["id"] = "q" + (questions.Count + 1); clean["label"] = label; clean["type"] = type; clean["required"] = Api.Bool(q, "required");
                if (type == "choice")
                {
                    List<string> options = new List<string>();
                    object ol;
                    if (q.TryGetValue("options", out ol))
                        foreach (object item in Items(ol)) { string t = Api.Clean(item as string, 60).Replace('\n', ' '); if (t.Length > 0 && !options.Contains(t) && options.Count < 12) options.Add(t); }
                    if (options.Count < 2) throw new ApiException(400, Api.Err("Seçenekli soruya en az iki seçenek yaz."));
                    clean["options"] = options;
                }
                questions.Add(clean);
            }
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["fields"] = fields; r["questions"] = questions;
        return new JavaScriptSerializer().Serialize(r);
    }

    private static Dictionary<string, object> SocialItem(int me, string url)
    {
        Dictionary<string, object> s = new Dictionary<string, object>();
        s["id"] = "sm" + Passwords.NewToken().Substring(0, 10); s["url"] = url; s["by"] = me; s["ts"] = Api.Ms(DateTime.UtcNow);
        return s;
    }

    /* ---------- oluştur: etkinlik ve akıştaki gönderisi tek işlemde ---------- */
    public static object Create(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        Dictionary<string, string> roles = Teams.RolesOf(conn, me);
        List<string> comms = new List<string>();
        object v;
        if (d.TryGetValue("communities", out v))
            foreach (object o in Items(v))
            {
                string c = o as string;
                if (c == null || !Social.Communities.ContainsKey(c)) throw new ApiException(400, Api.Err("Topluluk bulunamadı."));
                if (!Access.May(roles, c, "event")) throw new ApiException(403, Api.Err("Yalnızca yetkilisi olduğun topluluklar adına etkinlik oluşturabilirsin."));
                if (!comms.Contains(c)) comms.Add(c);
            }
        if (comms.Count == 0) throw new ApiException(400, Api.Err("Etkinliği düzenleyen topluluğu seç."));
        Fields f = ReadFields(d);
        if (f.Start < DateTime.UtcNow) throw new ApiException(400, Api.Err("Etkinlik tarihi geçmişte olamaz."));
        string form = ReadForm(d);
        string social = HttpsUrl(Api.Str(d, "social"), "Sosyal medya linki");
        string cover = Api.Str(d, "cover");
        if (cover.Length > 0 && !Uploads.IsKey(cover)) throw new ApiException(400, Api.Err("Geçersiz etkinlik fotoğrafı."));
        Social.PostFields p = Social.EventPost(d, comms[0], f.Title);

        using (SqlTransaction tx = conn.BeginTransaction())
        {
            Db.Lock(conn, tx, "uw-event:" + me);
            using (SqlCommand cmd = new SqlCommand("SELECT COUNT(*) FROM dbo.Events WHERE UserId = @me AND CreatedAt > DATEADD(DAY, -1, SYSUTCDATETIME())", conn, tx))
            {
                cmd.Parameters.AddWithValue("@me", me);
                if (Convert.ToInt32(cmd.ExecuteScalar()) >= PerDay) throw new ApiException(429, Api.Err("Bir günde en fazla " + PerDay + " etkinlik oluşturabilirsin."));
            }
            int id;
            using (SqlCommand cmd = new SqlCommand(
                "INSERT INTO dbo.Events (UserId, Communities, Title, Descr, Location, Link, StartAt, Capacity, MembersOnly, Form, Social, Cover) OUTPUT INSERTED.Id " +
                "VALUES (@me, @c, @t, @d, @l, @u, @s, @cap, @mo, @f, @so, @co)", conn, tx))
            {
                cmd.Parameters.AddWithValue("@me", me);
                cmd.Parameters.Add("@c", SqlDbType.VarChar, 400).Value = string.Join("|", comms);
                AddFields(cmd, f);
                cmd.Parameters.Add("@f", SqlDbType.NVarChar, -1).Value = form;
                cmd.Parameters.Add("@so", SqlDbType.NVarChar, -1).Value = social.Length == 0 ? "" : new JavaScriptSerializer().Serialize(new object[] { SocialItem(me, social) });
                cmd.Parameters.Add("@co", SqlDbType.VarChar, 100).Value = cover;
                id = Convert.ToInt32(cmd.ExecuteScalar());
            }
            // Kapak fotoğrafının sahibi etkinliktir: Uploads.PostId eksi etkinlik numarasıdır, gönderi silinince fotoğraf silinmez
            if (cover.Length > 0 && !Uploads.Attach(conn, tx, me, cover, -id)) throw new ApiException(400, Api.Err("Etkinlik fotoğrafı bulunamadı; yeniden eklemeyi dene."));
            Social.InsertPost(conn, tx, me, p, "v" + id);
            tx.Commit();
        }
        Audit(conn, me, comms, f.Title, "oluşturuldu");
        return Social.State(ctx, conn);
    }

    /* ---------- düzenle ---------- */
    public static object Edit(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = Editable(conn, me, d, false);
        Fields f = ReadFields(d);
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.Events SET Title = @t, Descr = @d, Location = @l, Link = @u, StartAt = @s, Capacity = @cap, MembersOnly = @mo WHERE Id = @id " +
            "AND (@cap = 0 OR @cap >= (SELECT COUNT(*) FROM dbo.EventRsvps WHERE EventId = @e AND Status = 'going')) " +
            "AND (@cap > 0 OR NOT EXISTS (SELECT 1 FROM dbo.EventRsvps WHERE EventId = @e AND Status = 'pending'))", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = "v" + id;
            AddFields(cmd, f);
            if (cmd.ExecuteNonQuery() == 0)
                throw new ApiException(409, Api.Err(f.Capacity > 0 ? "Kontenjan, onaylı katılımcı sayısından az olamaz." : "Kontenjan sınırını kaldırmadan önce bekleyen istekleri sonuçlandır."));
        }
        Audit(conn, me, Get(conn, "v" + id).Communities, f.Title, "düzenlendi");
        return Social.State(ctx, conn);
    }

    /* ---------- sil: kayıtlar, akıştaki gönderi ve fotoğraflar da silinir ---------- */
    public static object Delete(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = Editable(conn, me, d, true);
        string title = TitleOf(conn, id);
        string[] comms = Get(conn, "v" + id).Communities;
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            using (SqlCommand cmd = new SqlCommand(
                "DELETE FROM dbo.EventRsvps WHERE EventId = @e; DELETE FROM dbo.EventStaff WHERE EventId = @e; " +
                Uploads.MarkSql + " WHERE DeletedAt IS NULL AND (PostId = @neg OR PostId IN (SELECT Id FROM dbo.Posts WHERE EventId = @e)); " +
                "DELETE FROM dbo.Posts WHERE EventId = @e; DELETE FROM dbo.Items WHERE Ref = @e AND Kind IN ('rating', 'promo'); DELETE FROM dbo.Events WHERE Id = @id", conn, tx))
            {
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@neg", -id);
                cmd.Parameters.Add("@e", SqlDbType.VarChar, 24).Value = "v" + id;
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        Audit(conn, me, comms, title, "silindi");
        Uploads.Sweep();
        return Social.State(ctx, conn);
    }

    /* ---------- sosyal medya linkleri: { event, url } ekler, { event, remove } kaldırır ---------- */
    public static object SocialSet(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        int id = Editable(conn, me, d, false);
        string remove = Api.Str(d, "remove");
        string url = remove.Length > 0 ? "" : HttpsUrl(Api.Str(d, "url"), "Sosyal medya linki");
        if (remove.Length == 0 && url.Length == 0) throw new ApiException(400, Api.Err("Paylaşımın linkini yapıştır."));
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            Db.Lock(conn, tx, "uw-event-social:" + id);
            List<Dictionary<string, object>> list;
            using (SqlCommand cmd = new SqlCommand("SELECT Social FROM dbo.Events WHERE Id = @id", conn, tx))
            {
                cmd.Parameters.AddWithValue("@id", id);
                list = ReadSocial(cmd.ExecuteScalar() as string);
            }
            if (remove.Length > 0) list.RemoveAll(delegate(Dictionary<string, object> s) { return Api.Str(s, "id") == remove; });
            else
            {
                if (list.Count >= SocialMax) throw new ApiException(409, Api.Err("En fazla " + SocialMax + " link eklenebilir."));
                foreach (Dictionary<string, object> s in list) if (Api.Str(s, "url") == url) throw new ApiException(409, Api.Err("Bu link zaten ekli."));
                list.Add(SocialItem(me, url));
            }
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Events SET Social = @so WHERE Id = @id", conn, tx))
            {
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.Add("@so", SqlDbType.NVarChar, -1).Value = list.Count == 0 ? "" : new JavaScriptSerializer().Serialize(list);
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        return Social.State(ctx, conn);
    }
}
