// Ustaworld · hesaplar: doğrulama, kayıt, giriş, oturum, profil
// Tarayıcıdaki kurallarla aynıdır, ama burada yeniden denetlenir: tarayıcıdan gelen hiçbir şeye güvenilmez.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web;

public static class Accounts
{
    public const int PwMax = 128;
    private const int LockAfter = 5;
    private const int LockSeconds = 30;
    private const int LockMaxSeconds = 15 * 60;
    private const int SessionSeconds = 12 * 3600;
    private const int RememberSeconds = 30 * 86400;

    private static readonly Regex RxUsername = new Regex("^[a-z0-9_.]{3,20}$");
    private static readonly Regex RxEmail = new Regex("^([a-z0-9._%+-]{1,64})@([a-z0-9.-]+)$");
    private static readonly Regex RxDigits = new Regex("^[0-9]{5,15}$");
    private static readonly Regex RxClub = new Regex("^[a-z0-9_-]{1,40}$");
    private static readonly Regex RxPhone = new Regex(@"^\+?[0-9 ()-]{10,20}$");

    private const string Cols = "Id, Username, Email, Name, City, Dept, Phone, Role, EduKind, StudentNo, Grad, GradYear, Club, Note, PasswordHash, EmailVerified, FailedCount, LockCount, LockUntil, CreatedAt, LastLoginAt, PrevLoginAt, PwChangedAt";

    public class User
    {
        public int Id; public string Username, Email, Name, City, Dept, Phone, Role, EduKind, StudentNo, GradYear, Club, Note, PasswordHash;
        public bool Grad, EmailVerified; public int FailedCount, LockCount;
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

    // Tarayıcıya gönderilen hesap bilgisi: şifre özeti ve kilit sayaçları hiçbir zaman gönderilmez
    public static Dictionary<string, object> Public(User u)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["name"] = u.Name; d["username"] = u.Username; d["email"] = u.Email; d["city"] = u.City; d["dept"] = u.Dept;
        d["phone"] = u.Phone; d["role"] = u.Role; d["eduKind"] = u.EduKind; d["studentNo"] = u.StudentNo;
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
        string role = kind == "personel" ? "akademisyen" : "uye";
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
            using (SqlCommand cmd = new SqlCommand("SELECT (SELECT COUNT(*) FROM dbo.Users WHERE Username = @u), (SELECT COUNT(*) FROM dbo.Users WHERE Email = @e)", conn))
            {
                cmd.Parameters.Add("@u", SqlDbType.NVarChar, 20).Value = username;
                cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = email;
                using (SqlDataReader r = cmd.ExecuteReader())
                {
                    r.Read();
                    if (r.GetInt32(0) > 0) e["username"] = "Bu kullanıcı adı alınmış; başka bir tane seç.";
                    if (r.GetInt32(1) > 0) e["email"] = "Bu e-postayla zaten bir hesap var. Giriş yapmayı dene.";
                }
            }
        }
        if (e.Count > 0)
        {
            Dictionary<string, object> bad = Api.Err("Formdaki hataları düzelt.");
            bad["errors"] = e;
            throw new ApiException(400, bad);
        }

        int id;
        using (SqlCommand cmd = new SqlCommand(
            "INSERT INTO dbo.Users (Username, Email, Name, City, Dept, Role, EduKind, StudentNo, Grad, GradYear, Club, Note, PasswordHash, LastLoginAt) " +
            "OUTPUT INSERTED.Id VALUES (@username, @email, @name, @city, @dept, @role, @kind, @sno, @grad, @gy, @club, @note, @hash, SYSUTCDATETIME())", conn))
        {
            cmd.Parameters.Add("@username", SqlDbType.NVarChar, 20).Value = username;
            cmd.Parameters.Add("@email", SqlDbType.NVarChar, 254).Value = email;
            cmd.Parameters.Add("@name", SqlDbType.NVarChar, 40).Value = name;
            cmd.Parameters.Add("@city", SqlDbType.NVarChar, 30).Value = city;
            cmd.Parameters.Add("@dept", SqlDbType.NVarChar, 60).Value = dept.Length > 60 ? dept.Substring(0, 60) : dept;
            cmd.Parameters.Add("@role", SqlDbType.VarChar, 20).Value = role;
            cmd.Parameters.Add("@kind", SqlDbType.VarChar, 10).Value = kind;
            cmd.Parameters.Add("@sno", SqlDbType.VarChar, 15).Value = kind == "ogrenci" && !grad ? local.ToUpperInvariant() : "";
            cmd.Parameters.Add("@grad", SqlDbType.Bit).Value = grad;
            cmd.Parameters.Add("@gy", SqlDbType.VarChar, 4).Value = gradYear;
            cmd.Parameters.Add("@club", SqlDbType.VarChar, 40).Value = club;
            cmd.Parameters.Add("@note", SqlDbType.NVarChar, 300).Value = note;
            cmd.Parameters.Add("@hash", SqlDbType.VarChar, 200).Value = Passwords.Hash(password);
            try { id = Convert.ToInt32(cmd.ExecuteScalar()); }
            catch (SqlException ex)
            {
                if (ex.Number == 2601 || ex.Number == 2627)   // aynı anda gelen iki kayıt: benzersizlik ihlali
                {
                    Dictionary<string, object> dup = Api.Err("Bu kullanıcı adı ya da e-posta az önce alındı.");
                    Dictionary<string, string> de = new Dictionary<string, string>();
                    de["username"] = "Bu kullanıcı adı ya da e-posta kullanımda.";
                    dup["errors"] = de;
                    throw new ApiException(409, dup);
                }
                throw;
            }
        }
        // Kayıtta seçilen kulüp: liderin onay listesine bekleyen başvuru olarak düşer
        if (!grad && club.Length > 0 && Social.Communities.ContainsKey(club))
        {
            using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Memberships (UserId, Community, Status) VALUES (@id, @c, 'pending')", conn))
            {
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.Add("@c", SqlDbType.VarChar, 40).Value = club;
                cmd.ExecuteNonQuery();
            }
        }
        StartSession(ctx, conn, id, false);
        return Ok(ById(conn, id));
    }

    /* ---------- giriş ---------- */
    public static object Login(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        string ident = Api.Clean(Api.Str(d, "id"), 254).ToLowerInvariant();
        string pw = Api.Str(d, "password");
        bool remember = Api.Bool(d, "remember");
        if (ident.Length == 0 || pw.Length == 0) throw new ApiException(400, Api.Err("E-posta / kullanıcı adı ve şifreyi yaz."));

        User u = ByLogin(conn, ident);
        DateTime now = DateTime.UtcNow;
        if (u != null && u.LockUntil.HasValue && u.LockUntil.Value > now)
        {
            int left = (int)Math.Ceiling((u.LockUntil.Value - now).TotalSeconds);
            throw new ApiException(429, Api.Err("Çok fazla hatalı deneme. " + left + " saniye sonra tekrar dene."));
        }
        // Kullanıcı yoksa da özet hesaplanır: yanıt süresi hangi alanın hatalı olduğunu ele vermez
        bool ok = pw.Length <= PwMax && Passwords.Verify(pw, u == null ? null : u.PasswordHash) && u != null;
        if (!ok)
        {
            if (u == null) throw new ApiException(401, Api.Err("E-posta / kullanıcı adı veya şifre hatalı."));
            int failed = u.FailedCount + 1;
            if (failed >= LockAfter)
            {
                int locks = u.LockCount + 1;
                int seconds = (int)Math.Min(LockSeconds * Math.Pow(2, locks - 1), LockMaxSeconds);   // her kilitte süre ikiye katlanır
                using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET FailedCount = 0, LockCount = @l, LockUntil = DATEADD(SECOND, @s, SYSUTCDATETIME()) WHERE Id = @id", conn))
                {
                    cmd.Parameters.AddWithValue("@l", locks); cmd.Parameters.AddWithValue("@s", seconds); cmd.Parameters.AddWithValue("@id", u.Id);
                    cmd.ExecuteNonQuery();
                }
                string span = seconds >= 60 ? (seconds / 60) + " dakika" : seconds + " saniye";
                throw new ApiException(429, Api.Err("Çok fazla hatalı deneme. Güvenliğin için giriş " + span + " kilitlendi."));
            }
            using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET FailedCount = @f WHERE Id = @id", conn))
            {
                cmd.Parameters.AddWithValue("@f", failed); cmd.Parameters.AddWithValue("@id", u.Id);
                cmd.ExecuteNonQuery();
            }
            throw new ApiException(401, Api.Err("E-posta / kullanıcı adı veya şifre hatalı. Kalan deneme: " + (LockAfter - failed) + "."));
        }

        string rehash = Passwords.NeedsRehash(u.PasswordHash) ? Passwords.Hash(pw) : null;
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

    /* ---------- şifre değiştirme ---------- */
    public static object ChangePassword(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int id = Api.RequireUser(ctx, conn);
        User u = ById(conn, id);
        string oldPw = Api.Str(d, "old"), newPw = Api.Str(d, "new");
        if (oldPw.Length > PwMax || !Passwords.Verify(oldPw, u.PasswordHash)) throw new ApiException(400, Api.Err("Mevcut şifre hatalı."));
        string pe = PasswordError(newPw);
        if (pe.Length > 0) throw new ApiException(400, Api.Err(pe));
        if (oldPw == newPw) throw new ApiException(400, Api.Err("Yeni şifre mevcut şifreden farklı olmalı."));
        using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Users SET PasswordHash = @h, PwChangedAt = SYSUTCDATETIME() WHERE Id = @id", conn))
        {
            cmd.Parameters.Add("@h", SqlDbType.VarChar, 200).Value = Passwords.Hash(newPw);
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
    public static object Delete(HttpContext ctx, SqlConnection conn)
    {
        int id = Api.RequireUser(ctx, conn);
        // Yüklediği fotoğraflar depodan da silinir
        List<string> keys = new List<string>();
        using (SqlCommand cmd = new SqlCommand("SELECT ObjectKey FROM dbo.Uploads WHERE UserId = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            using (SqlDataReader rd = cmd.ExecuteReader()) while (rd.Read()) keys.Add(rd.GetString(0));
        }
        foreach (string k in keys) R2.TryDelete(k);
        // Oturumlar, gönderiler, üyelikler ve katılımlar ON DELETE CASCADE ile silinir; beğeni ve yüklemelerin yabancı anahtarı yok
        using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.PostLikes WHERE UserId = @id; DELETE FROM dbo.Uploads WHERE UserId = @id; DELETE FROM dbo.Users WHERE Id = @id", conn))
        {
            cmd.Parameters.AddWithValue("@id", id);
            cmd.ExecuteNonQuery();
        }
        Api.ClearSessionCookie(ctx);
        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true;
        return r;
    }
}
