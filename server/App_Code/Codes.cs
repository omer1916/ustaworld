// Ustaworld · e-postaya gönderilen tek kullanımlık kodlar: kayıt, ilk girişte doğrulama, şifre sıfırlama
//  - Tarayıcı bir "bilet" (256 bit rastgele), e-posta 6 haneli kodu alır; işlem için ikisi birden gerekir.
//    Başkasının adresiyle kayıt başlatan kişi kodu göremez, kodu gören kişi de başkasının biletini kullanamaz.
//  - Veritabanında yalnızca özetleri durur. Kod 15 dakika geçerlidir, 5 hatalı denemede ölür.
//  - Kayıt bilgileri kod onaylanana kadar burada bekler; hesap ancak ondan sonra açılır.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Threading;
using System.Web;

public static class Codes
{
    private const int Minutes = 15;
    private const int MaxTries = 5;
    private const int MaxSends = 4;
    private const int MailsPerAddress = 6;      // saatte
    private const int MailsPerIp = 200;         // saatte; kampüste çok kişi aynı adresi paylaşır

    public class Row { public string Kind, Email, Data, CodeHash; public int UserId, Tries; }

    private static string NewCode()
    {
        return (BitConverter.ToUInt32(Passwords.RandomBytes(4), 0) % 1000000).ToString("D6");
    }

    private static string HashOf(string ticket, string code) { return Passwords.Sha256Hex(ticket + ":" + code); }

    private static Dictionary<string, object> Reply(string ticket, string kind, string email, int tries)
    {
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["ok"] = true; d["pending"] = true; d["ticket"] = ticket; d["kind"] = kind; d["email"] = email;
        d["minutes"] = Minutes; d["tries"] = tries;
        return d;
    }

    private static ApiException Dead(string message)
    {
        Dictionary<string, object> e = Api.Err(message);
        e["reset"] = true;
        return new ApiException(410, e);
    }

    /* ---------- başlatma ----------
       userId = 0 ve data = "" ise bilet yalnızca görünüştedir: yanıt aynı kalır, kod hiçbir işe yaramaz. */
    public static object Start(HttpContext ctx, SqlConnection conn, string kind, string email, string shown, int userId, string data)
    {
        Guard.Limit("mail-ip:" + Guard.Client(ctx), MailsPerIp, 3600);
        Guard.Limit("mail:" + shown, MailsPerAddress, 3600);
        string ticket = Passwords.NewToken(), code = NewCode();
        using (SqlCommand cmd = new SqlCommand(
            "DELETE FROM dbo.EmailCodes WHERE ExpiresAt < DATEADD(HOUR, -1, SYSUTCDATETIME()); " +
            "INSERT INTO dbo.EmailCodes (TicketHash, Kind, Email, UserId, Data, CodeHash, ExpiresAt) " +
            "VALUES (@t, @k, @e, @u, @d, @c, DATEADD(MINUTE, " + Minutes + ", SYSUTCDATETIME()))", conn))
        {
            cmd.Parameters.Add("@t", SqlDbType.Char, 64).Value = Passwords.Sha256Hex(ticket);
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 10).Value = kind;
            cmd.Parameters.Add("@e", SqlDbType.NVarChar, 254).Value = email;
            cmd.Parameters.AddWithValue("@u", userId);
            cmd.Parameters.Add("@d", SqlDbType.NVarChar, -1).Value = data;
            cmd.Parameters.Add("@c", SqlDbType.Char, 64).Value = HashOf(ticket, code);
            cmd.ExecuteNonQuery();
        }
        Deliver(conn, kind, email, userId, data, code);
        return Reply(ticket, kind, shown, MaxTries);
    }

    public static object Resend(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        string ticket = Api.Str(d, "ticket");
        Row row = Find(conn, ticket);
        if (row == null) throw Dead("Bu işlemin süresi doldu. Baştan başla.");
        string shown = Api.Clean(Api.Str(d, "email"), 254).ToLowerInvariant();
        Guard.Limit("mail-ip:" + Guard.Client(ctx), MailsPerIp, 3600);
        Guard.Limit("mail:" + (row.Email.Length > 0 && row.Kind != "reset" ? row.Email : shown), MailsPerAddress, 3600);
        string code = NewCode();
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.EmailCodes SET CodeHash = @c, Tries = 0, Sends = Sends + 1, ExpiresAt = DATEADD(MINUTE, " + Minutes + ", SYSUTCDATETIME()) " +
            "WHERE TicketHash = @t AND Sends < " + MaxSends, conn))
        {
            cmd.Parameters.Add("@t", SqlDbType.Char, 64).Value = Passwords.Sha256Hex(ticket);
            cmd.Parameters.Add("@c", SqlDbType.Char, 64).Value = HashOf(ticket, code);
            if (cmd.ExecuteNonQuery() != 1) throw new ApiException(429, Api.Err("Bu işlem için daha fazla kod gönderilemiyor. Baştan başla."));
        }
        Deliver(conn, row.Kind, row.Email, row.UserId, row.Data, code);
        return Reply(ticket, row.Kind, row.Kind == "reset" ? shown : row.Email, MaxTries);
    }

    private static Row Find(SqlConnection conn, string ticket)
    {
        if (ticket.Length < 20 || ticket.Length > 100) return null;
        using (SqlCommand cmd = new SqlCommand("SELECT Kind, Email, UserId, Data FROM dbo.EmailCodes WHERE TicketHash = @t AND ExpiresAt > DATEADD(HOUR, -1, SYSUTCDATETIME())", conn))
        {
            cmd.Parameters.Add("@t", SqlDbType.Char, 64).Value = Passwords.Sha256Hex(ticket);
            using (SqlDataReader r = cmd.ExecuteReader())
            {
                if (!r.Read()) return null;
                Row row = new Row();
                row.Kind = r.GetString(0); row.Email = r.GetString(1); row.UserId = r.GetInt32(2); row.Data = r.GetString(3);
                return row;
            }
        }
    }

    /* ---------- kodu denetle: deneme önce sayılır, doğru kod yalnızca bir kez kullanılabilir ---------- */
    public static Row Take(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d, bool reset)
    {
        string ticket = Api.Str(d, "ticket"), code = Api.Str(d, "code").Trim();
        if (ticket.Length < 20 || ticket.Length > 100) throw Dead("Bu işlemin süresi doldu. Baştan başla.");
        Guard.Limit("code-ip:" + Guard.Client(ctx), 600, 3600);
        Row row = null;
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.EmailCodes SET Tries = Tries + 1 OUTPUT INSERTED.Kind, INSERTED.Email, INSERTED.UserId, INSERTED.Data, INSERTED.CodeHash, INSERTED.Tries " +
            "WHERE TicketHash = @t AND Tries < " + MaxTries + " AND ExpiresAt > SYSUTCDATETIME() AND " + (reset ? "Kind = 'reset'" : "Kind <> 'reset'"), conn))
        {
            cmd.Parameters.Add("@t", SqlDbType.Char, 64).Value = Passwords.Sha256Hex(ticket);
            using (SqlDataReader r = cmd.ExecuteReader())
                if (r.Read())
                {
                    row = new Row();
                    row.Kind = r.GetString(0); row.Email = r.GetString(1); row.UserId = r.GetInt32(2); row.Data = r.GetString(3);
                    row.CodeHash = r.GetString(4); row.Tries = r.GetInt32(5);
                }
        }
        if (row == null) throw new ApiException(400, Api.Err("Kodun süresi doldu ya da deneme hakkı bitti. Yeni kod iste."));
        bool real = row.Kind == "register" ? row.Data.Length > 0 : row.UserId > 0;
        bool match = Passwords.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(HashOf(ticket, code)), System.Text.Encoding.ASCII.GetBytes(row.CodeHash));
        if (!match || !real)
        {
            int left = MaxTries - row.Tries;
            Dictionary<string, object> e = Api.Err(left > 0 ? "Kod hatalı. Kalan deneme: " + left + "." : "Kod hatalı ve deneme hakkın bitti. Yeni kod iste.");
            e["tries"] = left;
            throw new ApiException(400, e);
        }
        using (SqlCommand cmd = new SqlCommand("DELETE FROM dbo.EmailCodes WHERE TicketHash = @t", conn))
        {
            cmd.Parameters.Add("@t", SqlDbType.Char, 64).Value = Passwords.Sha256Hex(ticket);
            if (cmd.ExecuteNonQuery() != 1) throw Dead("Bu kod az önce kullanıldı.");
        }
        return row;
    }

    /* ---------- ileti ---------- */
    private static void Deliver(SqlConnection conn, string kind, string email, int userId, string data, string code)
    {
        string subject, text;
        const string foot = "\r\n\r\nBu işlemi sen başlatmadıysan bu iletiyi yok sayabilirsin; kodu kimseyle paylaşma.\r\n\r\nUstaworld · ustaworld.com.tr";
        if (kind == "reset")
        {
            if (userId == 0) return;                                // hesap yok: aynı yanıt verilir, ileti gitmez
            subject = "Ustaworld şifre sıfırlama kodun";
            text = "Merhaba,\r\n\r\nŞifreni sıfırlamak için kodun: " + code + "\r\nKod " + Minutes + " dakika geçerli." + foot;
            // Gönderim süresi hesabın var olduğunu ele vermesin diye arka planda yapılır
            ThreadPool.QueueUserWorkItem(delegate { try { Mail.Send(email, subject, text); } catch (Exception) { } });
            return;
        }
        if (kind == "register" && data.Length == 0)
        {
            subject = "Ustaworld'de zaten bir hesabın var";
            text = "Merhaba,\r\n\r\nBu e-posta adresiyle yeni bir hesap açılmak istendi, ama adresin zaten kayıtlı. Giriş yapabilir ya da şifreni hatırlamıyorsan giriş ekranındaki \"Şifremi unuttum\" bağlantısını kullanabilirsin.\r\n\r\nBunu sen yapmadıysan bir şey yapman gerekmez.\r\n\r\nUstaworld · ustaworld.com.tr";
        }
        else
        {
            subject = "Ustaworld doğrulama kodun";
            text = "Merhaba,\r\n\r\nE-posta adresini doğrulamak için kodun: " + code + "\r\nKod " + Minutes + " dakika geçerli." + foot;
        }
        conn.Close();                                               // ileti giderken veritabanı bağlantısı tutulmaz
        Mail.Send(email, subject, text);
        conn.Open();
    }
}
