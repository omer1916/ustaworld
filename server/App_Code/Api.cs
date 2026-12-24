// Ustaworld · API yardımcıları: JSON okuma/yazma, oturum çerezi, istek denetimi
// Güvenlik kuralları:
//  - Yazma istekleri yalnızca POST + "X-Ustaworld: 1" başlığıyla kabul edilir. Başka bir site bu başlığı
//    CORS izni olmadan gönderemez; bu, çerezle kimlik doğrulamada CSRF'e karşı koruma sağlar.
//  - Oturum belirteci HttpOnly çerezde durur (JavaScript okuyamaz); veritabanında yalnızca SHA-256 özeti tutulur.
//  - Hata ayrıntıları istemciye gönderilmez.
using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.IO;
using System.Text;
using System.Web;
using System.Web.Script.Serialization;

public class ApiException : Exception
{
    public int Status;
    public object Body;
    public ApiException(int status, object body) : base("api") { Status = status; Body = body; }
}

public static class Api
{
    public const string CookieName = "uw_session";
    public const int MaxBody = 16 * 1024;
    // Varsayılan 2 MB sınırı kalabalık bir akışta aşılıp yanıtı düşürür; satır sayıları sorgularda ayrıca sınırlıdır
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };

    public static void Begin(HttpContext ctx)
    {
        ctx.Response.ContentType = "application/json; charset=utf-8";
        ctx.Response.Cache.SetCacheability(HttpCacheability.NoCache);
        ctx.Response.Cache.SetNoStore();
        ctx.Response.TrySkipIisCustomErrors = true;
    }

    public static void RequireWrite(HttpContext ctx)
    {
        if (ctx.Request.HttpMethod != "POST") throw new ApiException(405, Err("Bu işlem yalnızca POST ile yapılır."));
        if (ctx.Request.Headers["X-Ustaworld"] != "1") throw new ApiException(403, Err("İstek reddedildi."));
    }

    public static Dictionary<string, object> ReadBody(HttpContext ctx)
    {
        if (ctx.Request.ContentLength > MaxBody) throw new ApiException(413, Err("İstek çok büyük."));
        string text;
        using (StreamReader r = new StreamReader(ctx.Request.InputStream, Encoding.UTF8))
        {
            char[] buf = new char[MaxBody + 1];
            int n = r.ReadBlock(buf, 0, buf.Length);
            if (n > MaxBody) throw new ApiException(413, Err("İstek çok büyük."));
            text = new string(buf, 0, n);
        }
        if (text.Trim().Length == 0) return new Dictionary<string, object>();
        try
        {
            Dictionary<string, object> d = Json.Deserialize<Dictionary<string, object>>(text);
            return d ?? new Dictionary<string, object>();
        }
        catch (Exception) { throw new ApiException(400, Err("Geçersiz istek.")); }
    }

    public static string Str(Dictionary<string, object> d, string key)
    {
        object v;
        if (!d.TryGetValue(key, out v) || v == null) return "";
        string s = v as string;
        return s ?? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture);
    }

    public static bool Bool(Dictionary<string, object> d, string key)
    {
        object v;
        if (!d.TryGetValue(key, out v) || v == null) return false;
        if (v is bool) return (bool)v;
        string s = v as string;
        return s == "true" || s == "1" || s == "on";
    }

    // Yön değiştiren görünmez karakterleri sil, boşlukları kırp, uzunluğu sınırla
    public static string Clean(string s, int max)
    {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.Length);
        foreach (char c in s)
        {
            if ((c >= '\u202A' && c <= '\u202E') || (c >= '\u2066' && c <= '\u2069') || c == '\u200E' || c == '\u200F') continue;
            if (char.IsControl(c) && c != '\n') continue;
            sb.Append(c);
        }
        string t = sb.ToString().Trim();
        return t.Length > max ? t.Substring(0, max) : t;
    }

    public static Dictionary<string, object> Err(string message)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["ok"] = false; d["error"] = message;
        return d;
    }

    public static void Write(HttpContext ctx, int status, object body)
    {
        ctx.Response.StatusCode = status;
        ctx.Response.Write(Json.Serialize(body));
    }

    public static long Ms(DateTime? utc)
    {
        if (!utc.HasValue) return 0;
        return (long)(DateTime.SpecifyKind(utc.Value, DateTimeKind.Utc) - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    }

    /* ---------- oturum çerezi ---------- */
    public static void SetSessionCookie(HttpContext ctx, string token, int maxAgeSeconds)
    {
        string secure = ctx.Request.IsSecureConnection ? "; Secure" : "";
        string age = maxAgeSeconds > 0 ? "; Max-Age=" + maxAgeSeconds : "";
        ctx.Response.AppendHeader("Set-Cookie", CookieName + "=" + token + "; Path=/; HttpOnly; SameSite=Lax" + age + secure);
    }

    public static void ClearSessionCookie(HttpContext ctx)
    {
        string secure = ctx.Request.IsSecureConnection ? "; Secure" : "";
        ctx.Response.AppendHeader("Set-Cookie", CookieName + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + secure);
    }

    public static string SessionToken(HttpContext ctx)
    {
        HttpCookie c = ctx.Request.Cookies[CookieName];
        if (c == null || string.IsNullOrEmpty(c.Value) || c.Value.Length > 100) return null;
        return c.Value;
    }

    // Geçerli oturumun kullanıcı kimliği; oturum yoksa ya da süresi dolduysa 0.
    // E-posta servisi açıksa e-postası doğrulanmamış hesabın oturumu geçersizdir: girişte kod istenir.
    public static int CurrentUserId(HttpContext ctx, SqlConnection conn)
    {
        string token = SessionToken(ctx);
        if (token == null) return 0;
        using (SqlCommand cmd = new SqlCommand("SELECT s.UserId FROM dbo.Sessions s JOIN dbo.Users u ON u.Id = s.UserId WHERE s.TokenHash = @h AND s.ExpiresAt > SYSUTCDATETIME()" +
            (Mail.Configured ? " AND u.EmailVerified = 1" : ""), conn))
        {
            cmd.Parameters.AddWithValue("@h", Passwords.Sha256Hex(token));
            object v = cmd.ExecuteScalar();
            return v == null ? 0 : Convert.ToInt32(v);
        }
    }

    public static int RequireUser(HttpContext ctx, SqlConnection conn)
    {
        int id = CurrentUserId(ctx, conn);
        if (id == 0) throw new ApiException(401, Err("Oturum bulunamadı. Tekrar giriş yap."));
        return id;
    }
}
