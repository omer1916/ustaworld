// Ustaworld · Cloudflare R2 (S3 uyumlu) fotoğraf deposu
// Fotoğraflar sunucumuzdan geçmez: tarayıcı, sunucunun 10 dakikalığına imzaladığı adrese dosyayı doğrudan yükler.
// R2 anahtarları yalnızca web.config'te durur, tarayıcıya hiçbir zaman gönderilmez.
// İmza: AWS Signature V4, sorgu dizesiyle (presigned URL), bölge "auto", servis "s3".
using System;
using System.Configuration;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;

public static class R2
{
    private static string Setting(string name)
    {
        string v = ConfigurationManager.AppSettings[name];
        return v == null ? "" : v.Trim();
    }

    public static string AccountId { get { return Setting("R2AccountId"); } }
    public static string Bucket { get { return Setting("R2Bucket"); } }
    // İsteğe bağlı herkese açık okuma adresi (R2'ye bağlanan kendi alan adın, sonunda / olmadan).
    // Boşsa fotoğraflar süreli imzalı adresle okunur ve depo dışarıya kapalı kalabilir.
    // pub-xxxx.r2.dev kullanma: Türkiye'de bazı bağlantılardan açılmıyor (24.12.2026'da denendi) ve hız sınırı var.
    public static string PublicBase { get { return Setting("R2PublicBase").TrimEnd('/'); } }

    public static bool Configured
    {
        get
        {
            return AccountId.Length > 0 && Bucket.Length > 0 && Setting("R2AccessKeyId").Length > 0 &&
                   Setting("R2SecretAccessKey").Length > 0;
        }
    }

    private static string Host { get { return AccountId + ".r2.cloudflarestorage.com"; } }

    // Fotoğrafı gösterme adresi. İmza günün başına yuvarlanır: gün içinde adres değişmez, tarayıcı fotoğrafı yeniden indirmez.
    // İki gün geçerlidir; gece yarısından hemen önce açılan sayfada da en az 24 saat çalışır.
    public static string PublicUrl(string key)
    {
        if (PublicBase.StartsWith("https://")) return PublicBase + "/" + key;
        return Configured ? Presign(DateTime.UtcNow.Date, "GET", key, 2 * 86400, null, -1) : "";
    }

    // Yükleme adresi: içerik türü ve boyutu imzaya dahildir; tarayıcı başka tür ya da boyutta dosya gönderemez
    public static string PresignPut(string key, string contentType, long size)
    {
        return Presign(DateTime.UtcNow, "PUT", key, 600, contentType, size);
    }

    public static string PresignDelete(string key) { return Presign(DateTime.UtcNow, "DELETE", key, 300, null, -1); }

    // Dosyayı depodan sil; başarısızsa false döner ve Uploads.Sweep sonra yeniden dener
    public static bool TryDelete(string key)
    {
        if (!Configured) return false;
        try
        {
            ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;   // TLS 1.2
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(PresignDelete(key));
            req.Method = "DELETE";
            req.Timeout = 8000;
            using (WebResponse res = req.GetResponse()) { }
            return true;
        }
        catch (Exception) { return false; }
    }

    internal static string Presign(DateTime now, string method, string key, int expires, string contentType, long size)
    {
        string date = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        string amzDate = now.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture);
        string scope = date + "/auto/s3/aws4_request";
        string signedHeaders = contentType != null ? "content-length;content-type;host" : "host";
        string path = "/" + Bucket + "/" + key;   // anahtar yalnızca [A-Za-z0-9/_.-] içerir, kodlama gerekmez

        string query =
            "X-Amz-Algorithm=AWS4-HMAC-SHA256" +
            "&X-Amz-Credential=" + Uri.EscapeDataString(Setting("R2AccessKeyId") + "/" + scope) +
            "&X-Amz-Date=" + amzDate +
            "&X-Amz-Expires=" + expires +
            "&X-Amz-SignedHeaders=" + Uri.EscapeDataString(signedHeaders);

        string headers = contentType != null
            ? "content-length:" + size + "\ncontent-type:" + contentType + "\nhost:" + Host + "\n"
            : "host:" + Host + "\n";
        string canonical = method + "\n" + path + "\n" + query + "\n" + headers + "\n" + signedHeaders + "\nUNSIGNED-PAYLOAD";
        string toSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + Hex(Sha256(Encoding.UTF8.GetBytes(canonical)));

        byte[] k = Hmac(Encoding.UTF8.GetBytes("AWS4" + Setting("R2SecretAccessKey")), date);
        k = Hmac(k, "auto");
        k = Hmac(k, "s3");
        k = Hmac(k, "aws4_request");
        string signature = Hex(Hmac(k, toSign));
        return "https://" + Host + path + "?" + query + "&X-Amz-Signature=" + signature;
    }

    private static byte[] Hmac(byte[] key, string data)
    {
        using (HMACSHA256 h = new HMACSHA256(key)) { return h.ComputeHash(Encoding.UTF8.GetBytes(data)); }
    }
    private static byte[] Sha256(byte[] data)
    {
        using (SHA256 s = SHA256.Create()) { return s.ComputeHash(data); }
    }
    private static string Hex(byte[] b)
    {
        StringBuilder sb = new StringBuilder(b.Length * 2);
        foreach (byte x in b) sb.Append(x.ToString("x2"));
        return sb.ToString();
    }
}
