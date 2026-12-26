// Ustaworld · hesaplar: doğrulama, kayıt, giriş, oturum, profil
// Tarayıcıdaki kurallarla aynıdır, ama burada yeniden denetlenir: tarayıcıdan gelen hiçbir şeye güvenilmez.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Script.Serialization;

public static class Accounts
{
    public const int PwMax = 128;
    // Giriş kilidi ve istek sınırları: Guard.cs
    private const int FailedLoginsPerIp = 200;         // 10 dakikada, adres başına
    private const int FailedLoginsPerAccount = 200;    // saatte, tüm adreslerden toplam
    private const int RegistersPerIp = 150;            // saatte, adres başına
    private const int SessionSeconds = 12 * 3600;
    private const int RememberSeconds = 30 * 86400;

    private static readonly Regex RxUsername = new Regex("^[a-z0-9_.]{3,20}$");
    private static readonly Regex RxEmail = new Regex("^([a-z0-9._%+-]{1,64})@([a-z0-9.-]+)$");
    private static readonly Regex RxDigits = new Regex("^[0-9]{5,15}$");
    private static readonly Regex RxClub = new Regex("^[a-z0-9_-]{1,40}$");
    private static readonly Regex RxPhone = new Regex(@"^\+?[0-9 ()-]{10,20}$");

    private const string Cols = "Id, Username, Email, Name, City, Dept, Phone, Role, EduKind, StudentNo, Grad, GradYear, Club, Note, PasswordHash, EmailVerified, FailedCount, LockCount, LockUntil, CreatedAt, LastLoginAt, PrevLoginAt, PwChangedAt, " +
        "(SELECT sa.Tag + ':' + sa.Perms FROM dbo.SiteAdmins sa WHERE sa.UserId = dbo.Users.Id) AS Perms";

    public class User
    {
        public int Id; public string Username, Email, Name, City, Dept, Phone, Role, EduKind, StudentNo, GradYear, Club, Note, PasswordHash, Perms;
        public string Tag = ""; public bool Grad, EmailVerified, Granted; public int FailedCount, LockCount;
        public DateTime? LockUntil, CreatedAt, LastLoginAt, PrevLoginAt, PwChangedAt;
    }

    /* ---------- kurum e-postası: yalnızca Bursa Uludağ Üniversitesi, alan adı TAM eşleşmeli ---------- */
    public static string EduKindOf(string email, out string local)
    {
        local = "";
        Match m = RxEmail.Match((email ?? "").Trim().ToLowerInvariant());
        if (!m.Success) return null;
        local = m.Groups[1].Value;
        string domain = m.Groups[2].Value;
        if (domain == "ogr.uludag.edu.tr") return "ogrenci";
        if (domain == "uludag.edu.tr") return "personel";
        // Site yöneticisi okul dışı adresle de kaydolabilir; adresin sahibi olduğu e-postaya giden kodla kanıtlanır
        if (Mail.Configured && Teams.IsSiteAdmin(m.Value)) return "personel";
        return null;
    }

    public static string PasswordError(string pw)
    {
        if (pw.Length < 8) return "Şifre en az 8 karakter olmalı.";
        if (pw.Length > PwMax) return "Şifre en fazla " + PwMax + " karakter olabilir.";
        bool letter = false, digit = false;
        foreach (char c in pw) { if (char.IsLetter(c)) letter = true; if (char.IsDigit(c)) digit = true; }
        if (!letter || !digit) return "Şifre en az bir harf ve bir rakam içermeli.";
        return "";
    }

    /* ---------- okuma ---------- */
    private static User Read(SqlDataReader r)
    {
        User u = new User();
        u.Id = r.GetInt32(0); u.Username = r.GetString(1); u.Email = r.GetString(2); u.Name = r.GetString(3);
        u.City = r.GetString(4); u.Dept = r.GetString(5); u.Phone = r.GetString(6); u.Role = r.GetString(7);
        u.EduKind = r.GetString(8); u.StudentNo = r.GetString(9); u.Grad = r.GetBoolean(10); u.GradYear = r.GetString(11);
        u.Club = r.GetString(12); u.Note = r.GetString(13); u.PasswordHash = r.GetString(14); u.EmailVerified = r.GetBoolean(15);
        u.FailedCount = r.GetInt32(16); u.LockCount = r.GetInt32(17);
        u.LockUntil = r.IsDBNull(18) ? (DateTime?)null : r.GetDateTime(18);
        u.CreatedAt = r.IsDBNull(19) ? (DateTime?)null : r.GetDateTime(19);
        u.LastLoginAt = r.IsDBNull(20) ? (DateTime?)null : r.GetDateTime(20);
        u.PrevLoginAt = r.IsDBNull(21) ? (DateTime?)null : r.GetDateTime(21);
        u.PwChangedAt = r.IsDBNull(22) ? (DateTime?)null : r.GetDateTime(22);
        u.Granted = !r.IsDBNull(23); u.Perms = "";
        if (u.Granted) { string s = r.GetString(23); int i = s.IndexOf(':'); u.Tag = s.Substring(0, i); u.Perms = s.Substring(i + 1); }
        return u;
    }

    public static User ById(SqlConnection conn, int id)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT " + Cols + " FROM dbo.Users WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            using (SqlDataReader r = cmd.ExecuteReader()) { return r.Read() ? Read(r) : null; }
        }
    }

    private static User ByLogin(SqlConnection conn, string ident)
    {
        using (SqlCommand cmd = new SqlCommand("SELECT " + Cols + " FROM dbo.Users WHERE Email = @i OR Username = @i", conn))
        {
            cmd.Parameters.Add("@i", SqlDbType.NVarChar, 254).Value = ident;
            using (SqlDataReader r = cmd.ExecuteReader()) { return r.Read() ? Read(r) : null; }
        }
    }

    // Site yöneticisi web.config'ten, admin etiketi (izler, ayrıca verilen yetkileri kullanır) panelden gelir; ikisi de e-posta doğrulanmışsa geçerlidir
    public static bool IsAdmin(User u) { return u.EmailVerified && Teams.IsSiteAdmin(u.Email); }
    public static bool IsTagged(User u) { return u.EmailVerified && u.Granted && !IsAdmin(u); }
    // Tagından ve ayrıca verilenlerden gelen bütün yetkileri
    public static List<string> PermsOf(User u) { return IsTagged(u) ? Access.Effective(u.Tag, u.Perms) : new List<string>(); }

    // Tarayıcıya gönderilen hesap bilgisi: şifre özeti ve kilit sayaçları hiçbir zaman gönderilmez
    public static Dictionary<string, object> Public(User u)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["name"] = u.Name; d["username"] = u.Username; d["email"] = u.Email; d["city"] = u.City; d["dept"] = u.Dept;
        d["phone"] = u.Phone; d["role"] = u.Role; d["eduKind"] = u.EduKind; d["siteAdmin"] = IsAdmin(u); d["perms"] = PermsOf(u); d["adminTag"] = PermsOf(u).Contains("look"); d["tag"] = IsTagged(u) && Access.TagOf(u.Tag) != null ? Access.TagOf(u.Tag).Name : ""; d["studentNo"] = u.StudentNo;
        d["grad"] = u.Grad; d["gradYear"] = u.GradYear; d["club"] = u.Club; d["note"] = u.Note;
        d["emailVerified"] = u.EmailVerified; d["seeded"] = false;
        d["created"] = Api.Ms(u.CreatedAt); d["lastLogin"] = Api.Ms(u.LastLoginAt); d["prevLogin"] = Api.Ms(u.PrevLoginAt);
        d["pwChanged"] = Api.Ms(u.PwChangedAt);
        d["algo"] = "PBKDF2-SHA256 · tuzlu · " + Passwords.Iterations.ToString("N0", new System.Globalization.CultureInfo("tr-TR")) + " tur · sunucuda";
        return d;
    }

    public static Dictionary<string, object> Ok(User u)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["ok"] = true; d["account"] = Public(u);
        return d;
    }

    /* ---------- oturum ---------- */
    public static void StartSession(HttpContext ctx, SqlConnection conn, int userId, bool remember)
    {
        string token = Passwords.NewToken();
        int seconds = remember ? RememberSeconds : SessionSeconds;
        using (SqlCommand cmd = new SqlCommand(
            "DELETE FROM dbo.Sessions WHERE UserId = @u AND ExpiresAt <= SYSUTCDATETIME();" +
            "INSERT INTO dbo.Sessions (TokenHash, UserId, ExpiresAt, Remember) VALUES (@h, @u, DATEADD(SECOND, @s, SYSUTCDATETIME()), @r);", conn))
        {
            cmd.Parameters.AddWithValue("@h", Passwords.Sha256Hex(token));
            cmd.Parameters.AddWithValue("@u", userId);
            cmd.Parameters.AddWithValue("@s", seconds);
            cmd.Parameters.AddWithValue("@r", remember);
            cmd.ExecuteNonQuery();
        }
        // "Beni hatırla" yoksa çerez tarayıcı kapanınca silinir; sunucudaki oturum yine 12 saatte biter
        Api.SetSessionCookie(ctx, token, remember ? seconds : 0);
    }

    public static void EndSession(HttpContext ctx, SqlConnection conn)
    {
        string token = Api.SessionToken(ctx);
        if (token != null)
        {
            using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.Sessions WHERE TokenHash = @h", conn))
            {
                cmd.Parameters.AddWithValue("@h", Passwords.Sha256Hex(token));
                cmd.ExecuteNonQuery();
            }
        }
        Api.ClearSessionCookie(ctx);
    }

    private static void EndAllSessions(SqlConnection conn, int userId)
    {
        using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.Sessions WHERE UserId = @u", conn))
        {
            cmd.Parameters.AddWithValue("@u", userId);
            cmd.ExecuteNonQuery();
        }
    }

    /* ---------- kayıt ---------- */
    public static object Register(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Dictionary<string, string> e = new Dictionary<string, string>();
        string name = Api.Clean(Api.Str(d, "name"), 200);
        string username = Api.Clean(Api.Str(d, "username"), 200).ToLowerInvariant();
        string email = Api.Clean(Api.Str(d, "email"), 300).ToLowerInvariant();
        string city = Api.Clean(Api.Str(d, "city"), 30);
        string club = Api.Clean(Api.Str(d, "club"), 40);
        string dept = Api.Clean(Api.Str(d, "dept"), 200);
        string gradYear = Api.Clean(Api.Str(d, "gradYear"), 10);
        string note = Api.Clean(Api.Str(d, "note"), 400);
        string password = Api.Str(d, "password");
        string confirm = Api.Str(d, "confirm");
        bool grad = Api.Bool(d, "grad");

        if (name.Length < 3 || name.Length > 40) e["name"] = "Adını ve soyadını yaz (3–40 karakter).";
        if (!RxUsername.IsMatch(username)) e["username"] = "Kullanıcı adı 3–20 karakter olmalı; yalnızca a-z, rakam, nokta ve alt çizgi.";
        string local;
        string kind = EduKindOf(email, out local);
        if (email.Length > 254 || kind == null)
            e["email"] = "Şimdilik yalnızca Uludağ Üniversitesi e-postasıyla kayıt olunabiliyor: öğrenciler numara@ogr.uludag.edu.tr, personel ad@uludag.edu.tr.";
        else if (kind == "ogrenci" && !RxDigits.IsMatch(local))
            e["email"] = "Öğrenci e-postası öğrenci numaranla başlamalı (ör. 032190045@ogr.uludag.edu.tr).";
        string role = kind == "ogrenci" ? "uye" : "akademisyen";   // adres geçersizse yalnızca e-posta hatası döner
        string pe = PasswordError(password);
        if (pe.Length > 0) e["password"] = pe;
        else if (password != confirm) e["confirm"] = "Şifreler eşleşmiyor.";
        if (role == "uye")
        {
            if (!grad && !RxClub.IsMatch(club)) e["club"] = "Üye olmak istediğin kulübü seç.";
            if (dept.Length < 3 || dept.Length > 60) e["dept"] = "Okulunu ve bölümünü yaz.";
            if (grad)
            {
                int y; int now = DateTime.UtcNow.Year;
                if (gradYear.Length != 4 || !int.TryParse(gradYear, out y) || y < 1960 || y > now) e["gradYear"] = "Mezuniyet yılını yaz (1960–" + now + ").";
            }
        }
        else { grad = false; club = ""; }
        if (note.Length > 300) e["note"] = "Tanıtım en fazla 300 karakter olabilir.";
        if (!Api.Bool(d, "consent")) e["consent"] = "Devam etmek için kullanım koşullarını ve aydınlatma metnini onayla.";
        if (!grad) gradYear = "";
        if (club.Length > 0 && !RxClub.IsMatch(club)) club = "";

        if (e.Count == 0)
        {
            Guard.Limit("register:" + Guard.Client(ctx), RegistersPerIp, 3600);
            using (SqlCommand cmd = new SqlCommand("SELECT (SELECT COUNT(*) FROM dbo.Users WHERE Username = @u), (SELECT COUNT(*) FROM dbo.Users WHERE Email = @e)", conn))
            {
                cmd.Parameters.Add("@u", SqlDbType.NVarChar, 20).Value = username;
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = email;
                using (SqlDataReader r = cmd.ExecuteReader())
                {
                    r.Read();
                    // Kullanıcı adı doluysa e-postanın durumu söylenmez: kayıt açmadan e-posta yoklanamasın
                    if (r.GetInt32(0) > 0 || Teams.IsReserved(username)) e["username"] = "Bu kullanıcı adı alınmış; başka bir tane seç.";
                    else if (r.GetInt32(1) > 0 && !Mail.Configured) e["email"] = "Bu e-postayla zaten bir hesap var. Giriş yapmayı dene.";
                }
            }
        }
        if (e.Count > 0)
        {
            Dictionary<string, object> bad = Api.Err("Formdaki hataları düzelt.");
            bad["errors"] = e;
            throw new ApiException(400, bad);
        }

        Reg g = new Reg();
        g.Username = username; g.Email = email; g.Name = name; g.City = city;
        g.Dept = dept.Length > 60 ? dept.Substring(0, 60) : dept;
        g.Role = role; g.Kind = kind; g.StudentNo = kind == "ogrenci" && !grad ? local.ToUpperInvariant() : "";
        g.Grad = grad; g.GradYear = gradYear; g.Club = club; g.Note = note; g.Hash = Guard.Hash(conn, password);
        if (Mail.Configured)
        {
            // Hesap ancak e-postaya giden kod girilince açılır. Adres zaten doğrulanmış bir hesaba aitse yanıt aynıdır,
            // sahibine "zaten hesabın var" iletisi gider: kayıt ekranından kimin üye olduğu öğrenilemez.
            User same = ByLogin(conn, email);
            bool taken = same != null && same.EmailVerified;
            return Codes.Start(ctx, conn, "register", email, email, 0, taken ? "" : new JavaScriptSerializer().Serialize(g));
        }
        int id = Create(conn, g, false);
        StartSession(ctx, conn, id, false);
        return Ok(ById(conn, id));
    }

    // Kod bekleyen kaydın bilgileri (şifrenin yalnızca özeti)
    public class Reg
    {
        public string Username, Email, Name, City, Dept, Role, Kind, StudentNo, GradYear, Club, Note, Hash;
        public bool Grad;
    }

    // Sponsor hesabı: kaydolunamaz, site yöneticisi açar. Şifresi rastgeledir; sponsor "Şifremi unuttum" ile kendi şifresini belirler
    public static int CreateSponsor(SqlConnection conn, string email, string name, string username)
    {
        Reg g = new Reg();
        g.Username = username; g.Email = email; g.Name = name.Length > 40 ? name.Substring(0, 40) : name; g.City = ""; g.Dept = ""; g.Role = "marka"; g.Kind = "sponsor";
        g.StudentNo = ""; g.GradYear = ""; g.Club = ""; g.Note = ""; g.Hash = Guard.Hash(conn, Passwords.NewToken() + "a1");
        return Create(conn, g, false);
    }

    private static int Create(SqlConnection conn, Reg g, bool verified)
    {
        int id;
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            // Aynı adresle doğrulanmadan açılmış eski hesap: adresin sahibi şimdi kanıtlandı, eskisi silinir
            if (verified)
                using (SqlCommand cmd = new SqlCommand(
                    "DECLARE @old INT = (SELECT Id FROM dbo.Users WHERE Email = @e AND EmailVerified = 0); " +
                    "IF @old IS NOT NULL BEGIN DELETE FROM dbo.PostLikes WHERE UserId = @old; " + People.WipeSql("@old") +
                    Uploads.MarkSql + " WHERE UserId = @old AND DeletedAt IS NULL AND ISNULL(PostId, 0) <> " + Uploads.OfCommunity + "; DELETE FROM dbo.Users WHERE Id = @old; END", conn, tx))
                {
                    cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = g.Email;
                    cmd.ExecuteNonQuery();
                }
            using (SqlCommand cmd = new SqlCommand(
                "INSERT INTO dbo.Users (Username, Email, Name, City, Dept, Role, EduKind, StudentNo, Grad, GradYear, Club, Note, PasswordHash, EmailVerified, LastLoginAt) " +
                "OUTPUT INSERTED.Id VALUES (@username, @email, @name, @city, @dept, @role, @kind, @sno, @grad, @gy, @club, @note, @hash, @ver, SYSUTCDATETIME())", conn, tx))
            {
                cmd.Parameters.Add("@username", SqlDbType.NVarChar, 20).Value = g.Username;
                cmd.Parameters.Add("@email", SqlDbType.NVarChar, 254).Value = g.Email;
                cmd.Parameters.Add("@name", SqlDbType.NVarChar, 40).Value = g.Name;
                cmd.Parameters.Add("@city", SqlDbType.NVarChar, 30).Value = g.City;
                cmd.Parameters.Add("@dept", SqlDbType.NVarChar, 60).Value = g.Dept;
                cmd.Parameters.Add("@role", SqlDbType.VarChar, 20).Value = g.Role;
                cmd.Parameters.Add("@kind", SqlDbType.VarChar, 10).Value = g.Kind;
                cmd.Parameters.Add("@sno", SqlDbType.VarChar, 15).Value = g.StudentNo;
                cmd.Parameters.Add("@grad", SqlDbType.Bit).Value = g.Grad;
                cmd.Parameters.Add("@gy", SqlDbType.VarChar, 4).Value = g.GradYear;
                cmd.Parameters.Add("@club", SqlDbType.VarChar, 40).Value = g.Club;
                cmd.Parameters.Add("@note", SqlDbType.NVarChar, 300).Value = g.Note;
                cmd.Parameters.Add("@hash", SqlDbType.VarChar, 200).Value = g.Hash;
                cmd.Parameters.Add("@ver", SqlDbType.Bit).Value = verified;
                try { id = Convert.ToInt32(cmd.ExecuteScalar()); }
                catch (SqlException ex)
                {
                    if (ex.Number == 2601 || ex.Number == 2627)   // aynı anda gelen iki kayıt: benzersizlik ihlali
                    {
                        Dictionary<string, object> dup = Api.Err(verified
                            ? "Seçtiğin kullanıcı adı ya da e-posta bu sırada kullanıldı. Kaydı baştan yap ya da giriş yapmayı dene."
                            : "Bu kullanıcı adı ya da e-posta az önce alındı.");
                        Dictionary<string, string> de = new Dictionary<string, string>();
                        de["username"] = "Bu kullanıcı adı ya da e-posta kullanımda.";
                        dup["errors"] = de; dup["reset"] = true;
                        throw new ApiException(409, dup);
                    }
                    throw;
                }
            }
            // Kayıtta seçilen kulüp: liderin onay listesine bekleyen başvuru olarak düşer
            if (!g.Grad && g.Club.Length > 0 && Social.Communities.ContainsKey(g.Club))
                using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Memberships (UserId, Community, Status) VALUES (@id, @c, 'pending')", conn, tx))
                {
                    cmd.Parameters.AddWithValue("@id", id);
                    cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = g.Club;
                    cmd.ExecuteNonQuery();
                }
            tx.Commit();
        }
        return id;
    }

    /* ---------- e-posta kodu: kaydı tamamla ya da var olan hesabı doğrula ---------- */
    public static object Verify(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        Codes.Row row = Codes.Take(ctx, conn, d, false);
        int id;
        bool remember = false;
        if (row.Kind == "register")
        {
            Reg g = new JavaScriptSerializer().Deserialize<Reg>(row.Data);
            if (Teams.IsReserved(g.Username))
            {
                Dictionary<string, object> bad = Api.Err("Bu kullanıcı adı alınmış. Kaydı başka bir adla baştan yap.");
                bad["reset"] = true;
                throw new ApiException(409, bad);
            }
            id = Create(conn, g, true);
        }
        else
        {
            id = row.UserId;
            remember = row.Data == "1";
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET EmailVerified = 1, PrevLoginAt = LastLoginAt, LastLoginAt = SYSUTCDATETIME() WHERE Id = @id AND Email = @e", conn))
            {
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = row.Email;
                if (cmd.ExecuteNonQuery() != 1) throw new ApiException(410, Api.Err("Hesap bulunamadı."));
            }
            // Doğrulanmadan önce açılmış oturumlar bu kodla geçerlilik kazanmasın
            EndAllSessions(conn, id);
        }
        StartSession(ctx, conn, id, remember);
        return Ok(ById(conn, id));
    }

    /* ---------- şifre sıfırlama: hesap olsun olmasın yanıt aynıdır ---------- */
    public static object Forgot(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        if (!Mail.Configured) throw new ApiException(503, Api.Err("E-postayla şifre sıfırlama henüz açık değil. Şifreni sıfırlatmak için site yöneticisine kurum e-postanla yaz."));
        string ident = Api.Clean(Api.Str(d, "id"), 254).ToLowerInvariant();
        if (ident.Length < 3) throw new ApiException(400, Api.Err("E-posta adresini ya da kullanıcı adını yaz."));
        User u = ByLogin(conn, ident);
        return Codes.Start(ctx, conn, "reset", u == null ? "" : u.Email, ident, u == null ? 0 : u.Id, "");
    }

    public static object Reset(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        string pw = Api.Str(d, "password");
        string pe = PasswordError(pw);
        if (pe.Length == 0 && pw != Api.Str(d, "confirm")) pe = "Şifreler eşleşmiyor.";
        if (pe.Length > 0)
        {
            Dictionary<string, object> bad = Api.Err(pe);
            bad["field"] = "password";
            throw new ApiException(400, bad);
        }
        Codes.Row row = Codes.Take(ctx, conn, d, true);
        string hash = Guard.Hash(conn, pw);
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET PasswordHash = @h, PwChangedAt = SYSUTCDATETIME(), EmailVerified = 1 WHERE Id = @id AND Email = @e", conn))
        {
            cmd.Parameters.Add("@h", SqlDbType.VarChar, 200).Value = hash;
            cmd.Parameters.AddWithValue("@id", row.UserId);
            cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = row.Email;
            if (cmd.ExecuteNonQuery() != 1) throw new ApiException(410, Api.Err("Hesap bulunamadı."));
        }
        EndAllSessions(conn, row.UserId);      // şifreyi ele geçiren biri varsa her yerden çıkarılır
        StartSession(ctx, conn, row.UserId, false);
        return Ok(ById(conn, row.UserId));
    }

    /* ---------- giriş ---------- */
    public static object Login(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        string ident = Api.Clean(Api.Str(d, "id"), 254).ToLowerInvariant();
        string pw = Api.Str(d, "password");
        bool remember = Api.Bool(d, "remember");
        if (ident.Length == 0 || pw.Length == 0) throw new ApiException(400, Api.Err("E-posta / kullanıcı adı ve şifreyi yaz."));

        string ip = Guard.Client(ctx);
        string ipKey = "login-ip:" + ip, pairKey = "login:" + ip + ":" + ident;
        Guard.Limit(ipKey, FailedLoginsPerIp, 600);
        int left = Guard.Try(pairKey);

        // Kullanıcı yoksa da aynı işlemler yapılır ve aynı yanıt verilir: hesabın var olup olmadığı anlaşılmaz
        User u = ByLogin(conn, ident);
        string acctKey = "login-acct:" + (u == null ? ident : "#" + u.Id);
        Guard.Limit(acctKey, FailedLoginsPerAccount, 3600);
        bool ok = pw.Length <= PwMax && Guard.Verify(conn, pw, u == null ? null : u.PasswordHash) && u != null;
        if (!ok)
        {
            if (left == 0) throw new ApiException(429, Api.Err("Çok fazla hatalı deneme. Güvenliğin için giriş bir süre kilitlendi; biraz sonra tekrar dene."));
            throw new ApiException(401, Api.Err("E-posta / kullanıcı adı veya şifre hatalı. Kalan deneme: " + left + "."));
        }
        Guard.Success(pairKey); Guard.Refund(ipKey); Guard.Refund(acctKey);
        // E-posta servisi açılmadan önce açılmış hesaplar: şifre doğru, ama önce adres doğrulanır
        if (Mail.Configured && !u.EmailVerified) return Codes.Start(ctx, conn, "verify", u.Email, u.Email, u.Id, remember ? "1" : "0");

        string rehash = Passwords.NeedsRehash(u.PasswordHash) ? Guard.Hash(conn, pw) : null;
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.Users SET FailedCount = 0, LockCount = 0, LockUntil = NULL, PrevLoginAt = LastLoginAt, LastLoginAt = SYSUTCDATETIME()" +
            (rehash != null ? ", PasswordHash = @h" : "") + " WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", u.Id);
            if (rehash != null) cmd.Parameters.Add("@h", SqlDbType.VarChar, 200).Value = rehash;
            cmd.ExecuteNonQuery();
        }
        StartSession(ctx, conn, u.Id, remember);
        return Ok(ById(conn, u.Id));
    }

    // Açık oturumda şifreyi yeniden sor (şifre değiştirme, hesap silme); hatalı denemeler girişteki gibi sayılır
    private static void CheckPassword(SqlConnection conn, User u, string pw, string error)
    {
        string key = "pw:" + u.Id;
        Guard.Try(key);
        if (pw.Length == 0 || pw.Length > PwMax || !Guard.Verify(conn, pw, u.PasswordHash)) throw new ApiException(400, Api.Err(error));
        Guard.Success(key);
    }

    /* ---------- şifre değiştirme ---------- */
    public static object ChangePassword(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int id = Api.RequireUser(ctx, conn);
        User u = ById(conn, id);
        string oldPw = Api.Str(d, "old"), newPw = Api.Str(d, "new");
        CheckPassword(conn, u, oldPw, "Mevcut şifre hatalı.");
        string pe = PasswordError(newPw);
        if (pe.Length > 0) throw new ApiException(400, Api.Err(pe));
        if (oldPw == newPw) throw new ApiException(400, Api.Err("Yeni şifre mevcut şifreden farklı olmalı."));
        string hash = Guard.Hash(conn, newPw);
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET PasswordHash = @h, PwChangedAt = SYSUTCDATETIME() WHERE Id = @id", conn))
        {
            cmd.Parameters.Add("@h", SqlDbType.VarChar, 200).Value = hash;
            cmd.Parameters.AddWithValue("@id", id);
            cmd.ExecuteNonQuery();
        }
        // Diğer tüm oturumlar kapanır; bu tarayıcıda yeni bir oturum açılır
        bool remember = Api.Bool(d, "remember");
        EndAllSessions(conn, id);
        StartSession(ctx, conn, id, remember);
        return Ok(ById(conn, id));
    }

    /* ---------- profil ---------- */
    public static object UpdateProfile(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int id = Api.RequireUser(ctx, conn);
        User u = ById(conn, id);
        string name = d.ContainsKey("name") ? Api.Clean(Api.Str(d, "name"), 40) : u.Name;
        if (name.Length < 3) name = u.Name;
        string city = d.ContainsKey("city") ? Api.Clean(Api.Str(d, "city"), 30) : u.City;
        string dept = d.ContainsKey("dept") ? Api.Clean(Api.Str(d, "dept"), 60) : u.Dept;
        string phone = d.ContainsKey("phone") ? Api.Clean(Api.Str(d, "phone"), 20) : u.Phone;
        if (phone.Length > 0 && !RxPhone.IsMatch(phone)) throw new ApiException(400, Api.Err("Telefonu rakamlarla yaz (ör. 0532 123 45 67) ya da boş bırak."));
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET Name = @n, City = @c, Dept = @d, Phone = @p WHERE Id = @id", conn))
        {
            cmd.Parameters.Add("@n", SqlDbType.NVarChar, 40).Value = name;
            cmd.Parameters.Add("@c", SqlDbType.NVarChar, 30).Value = city;
            cmd.Parameters.Add("@d", SqlDbType.NVarChar, 60).Value = dept;
            cmd.Parameters.Add("@p", SqlDbType.NVarChar, 20).Value = phone;
            cmd.Parameters.AddWithValue("@id", id);
            cmd.ExecuteNonQuery();
        }
        return Ok(ById(conn, id));
    }

    /* ---------- hesap silme ---------- */
    public static object Delete(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int id = Api.RequireUser(ctx, conn);
        CheckPassword(conn, ById(conn, id), Api.Str(d, "password"), "Şifre hatalı; hesap silinmedi.");
        Wipe(conn, id);
        Api.ClearSessionCookie(ctx);
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true;
        return r;
    }

    // Hesabı ve kişiye bağlı bütün kayıtları tek işlemde siler (kişinin kendisi ya da site yöneticisi: Admin.UserDelete).
    // Oturumlar, gönderiler, üyelikler ve katılımlar ON DELETE CASCADE ile silinir; beğeni ve yüklemelerin yabancı anahtarı yok.
    // Fotoğraflar silinecek diye işaretlenir; dosyaları depodan arka planda Uploads.Sweep siler.
    public static void Wipe(SqlConnection conn, int id)
    {
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.PostLikes WHERE UserId = @id; " + People.WipeSql("@id") + Uploads.MarkSql + " WHERE UserId = @id AND DeletedAt IS NULL AND ISNULL(PostId, 0) <> " + Uploads.OfCommunity + "; DELETE FROM dbo.Users WHERE Id = @id", conn, tx))
            {
                cmd.Parameters.AddWithValue("@id", id);
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        Uploads.Sweep();
    }
}
