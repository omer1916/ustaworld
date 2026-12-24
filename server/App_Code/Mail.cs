// Ustaworld · e-posta gönderimi (doğrulama ve şifre sıfırlama kodları)
// İki yol vardır, ayarlar yalnızca web.config'te durur:
//  - BrevoApiKey doluysa Brevo'nun HTTPS adresi kullanılır (hosting SMTP portlarını kapatsa da çalışır),
//  - değilse SmtpHost / SmtpPort / SmtpUser / SmtpPass ile SMTP (STARTTLS) kullanılır.
// Hiçbiri dolu değilse Configured false döner ve site e-posta doğrulaması olmadan çalışır.
// İletiye kullanıcının yazdığı hiçbir metin (ad, not...) konmaz: başkasının adresine istenmeyen içerik gönderilemesin.
using System;
using System.Collections.Generic;
using System.Configuration;
using System.IO;
using System.Net;
using System.Net.Mail;
using System.Text;
using System.Threading;
using System.Web.Hosting;
using System.Web.Script.Serialization;

public static class Mail
{
    private const int TimeoutMs = 12000;
    private static readonly SemaphoreSlim Slots = new SemaphoreSlim(16);

    private static string Setting(string name)
    {
        string v = ConfigurationManager.AppSettings[name];
        return v == null ? "" : v.Trim();
    }

    private static bool UsesBrevo { get { return Setting("BrevoApiKey").Length > 0; } }

    public static bool Configured
    {
        get
        {
            return Setting("MailFrom").IndexOf('@') > 0 &&
                   (UsesBrevo || (Setting("SmtpHost").Length > 0 && Setting("SmtpUser").Length > 0 && Setting("SmtpPass").Length > 0));
        }
    }

    // Yönetici paneli için son hata satırları (alıcı adresi içermez)
    public static List<string> LastErrors(int max)
    {
        List<string> list = new List<string>();
        try
        {
            string file = HostingEnvironment.MapPath("~/App_Data/mail.log");
            if (file == null) return list;
            lock (LogGate)
            {
                if (!File.Exists(file)) return list;
                string[] lines = File.ReadAllLines(file, Encoding.UTF8);
                for (int i = lines.Length - 1; i >= 0 && list.Count < max; i--)
                    if (lines[i].Trim().Length > 0) list.Add(lines[i].Length > 300 ? lines[i].Substring(0, 300) : lines[i]);
            }
        }
        catch (Exception) { /* günlük okunamıyorsa liste boş kalır */ }
        return list;
    }

    // Gönderilemezse ApiException(502) atar; neden App_Data/mail.log dosyasına yazılır (alıcı adresi yazılmaz)
    public static void Send(string to, string subject, string text)
    {
        if (!Slots.Wait(5000)) throw Failed();
        try
        {
            ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;   // TLS 1.2
            if (UsesBrevo) SendBrevo(to, subject, text); else SendSmtp(to, subject, text);
        }
        catch (WebException ex) { Log("brevo", BrevoError(ex)); throw Failed(); }
        catch (SmtpException ex) { Log("smtp", ex.StatusCode + (ex.InnerException == null ? "" : " / " + ex.InnerException.GetType().Name)); throw Failed(); }
        catch (Exception ex) { Log("hata", ex.GetType().Name); throw Failed(); }
        finally { Slots.Release(); }
    }

    private static ApiException Failed()
    {
        return new ApiException(502, Api.Err("E-posta şu an gönderilemedi. Birkaç dakika sonra tekrar dene."));
    }

    private static string FromName { get { string n = Setting("MailFromName"); return n.Length > 0 ? n : "Ustaworld"; } }

    private static void SendBrevo(string to, string subject, string text)
    {
        Dictionary<string, object> from = new Dictionary<string, object>();
        from["name"] = FromName; from["email"] = Setting("MailFrom");
        Dictionary<string, object> rcpt = new Dictionary<string, object>();
        rcpt["email"] = to;
        Dictionary<string, object> body = new Dictionary<string, object>();
        body["sender"] = from; body["to"] = new object[] { rcpt }; body["subject"] = subject; body["textContent"] = text;
        byte[] data = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(body));

        HttpWebRequest req = (HttpWebRequest)WebRequest.Create("https://api.brevo.com/v3/smtp/email");
        req.Method = "POST"; req.ContentType = "application/json"; req.Accept = "application/json";
        req.Timeout = TimeoutMs; req.ReadWriteTimeout = TimeoutMs; req.AllowAutoRedirect = false;
        req.Headers["api-key"] = Setting("BrevoApiKey");
        req.ContentLength = data.Length;
        using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
        using (WebResponse res = req.GetResponse()) { }
    }

    private static string BrevoError(WebException ex)
    {
        HttpWebResponse r = ex.Response as HttpWebResponse;
        if (r == null) return ex.Status.ToString();
        using (r)
        using (StreamReader sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8))
        {
            char[] buf = new char[300];
            int n = sr.ReadBlock(buf, 0, buf.Length);
            return (int)r.StatusCode + " " + new string(buf, 0, n);
        }
    }

    private static void SendSmtp(string to, string subject, string text)
    {
        int port;
        if (!int.TryParse(Setting("SmtpPort"), out port)) port = 587;
        string host = Setting("SmtpHost");
        using (MailMessage m = new MailMessage())
        using (SmtpClient c = new SmtpClient(host, port))
        {
            m.From = new MailAddress(Setting("MailFrom"), FromName, Encoding.UTF8);
            m.To.Add(new MailAddress(to));
            m.Subject = subject; m.SubjectEncoding = Encoding.UTF8;
            m.Body = text; m.BodyEncoding = Encoding.UTF8; m.IsBodyHtml = false;
            c.EnableSsl = host != "127.0.0.1";      // yalnızca bilgisayardaki deneme sunucusunda şifresiz
            c.UseDefaultCredentials = false;
            c.Credentials = new NetworkCredential(Setting("SmtpUser"), Setting("SmtpPass"));
            c.Timeout = TimeoutMs;
            c.Send(m);
        }
    }

    private static readonly object LogGate = new object();
    private static void Log(string kind, string detail)
    {
        try
        {
            string dir = HostingEnvironment.MapPath("~/App_Data");   // IIS bu klasörü dışarıya sunmaz
            if (dir == null) return;
            detail = detail.Replace('\r', ' ').Replace('\n', ' ');
            lock (LogGate)
            {
                Directory.CreateDirectory(dir);
                string file = Path.Combine(dir, "mail.log");
                if (File.Exists(file) && new FileInfo(file).Length > 200000) File.Delete(file);
                File.AppendAllText(file, DateTime.UtcNow.ToString("s") + "Z " + kind + " " + detail + "\r\n", Encoding.UTF8);
            }
        }
        catch (Exception) { /* günlük yazılamıyorsa gönderim hatası yine kullanıcıya bildirilir */ }
    }
}
