// Ustaworld · veritabanı bağlantısı
// Bağlantı cümlesi web.config içindeki "UstaworldDb" kaydından okunur; şifre kodda ya da tarayıcıda hiç bulunmaz.
// Not: IIS App_Code klasörünü çalışırken derler (C# 5); yeni dil özellikleri kullanılmamalı.
using System.Configuration;
using System.Data.SqlClient;

public static class Db
{
    public static SqlConnection Open()
    {
        ConnectionStringSettings cs = ConfigurationManager.ConnectionStrings["UstaworldDb"];
        if (cs == null || string.IsNullOrEmpty(cs.ConnectionString))
            throw new ConfigurationErrorsException("UstaworldDb bağlantı cümlesi web.config içinde tanımlı değil.");
        SqlConnection conn = new SqlConnection(cs.ConnectionString);
        conn.Open();
        return conn;
    }

    // Bağlantı süresince ada özel kilit (işlem açmadan); iş bitince bırakılır
    public static T Held<T>(SqlConnection conn, string name, System.Func<T> work)
    {
        using (SqlCommand cmd = new SqlCommand(
            "DECLARE @r INT; EXEC @r = sp_getapplock @Resource = @n, @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 5000; SELECT @r", conn))
        {
            cmd.Parameters.Add("@n", System.Data.SqlDbType.NVarChar, 255).Value = name;
            if (System.Convert.ToInt32(cmd.ExecuteScalar()) < 0) throw new ApiException(503, Api.Err("Sunucu şu an yoğun. Birkaç saniye sonra tekrar dene."));
        }
        try { return work(); }
        finally
        {
            using (SqlCommand cmd = new SqlCommand("EXEC sp_releaseapplock @Resource = @n, @LockOwner = 'Session'", conn))
            {
                cmd.Parameters.Add("@n", System.Data.SqlDbType.NVarChar, 255).Value = name;
                try { cmd.ExecuteNonQuery(); } catch (SqlException) { /* bağlantı koptuysa kilit de düşer */ }
            }
        }
    }

    // İşlem süresince ada özel kilit: "say, sonra ekle" adımları aynı anda gelen isteklerle aşılamaz
    public static void Lock(SqlConnection conn, SqlTransaction tx, string name)
    {
        using (SqlCommand cmd = new SqlCommand(
            "DECLARE @r INT; EXEC @r = sp_getapplock @Resource = @n, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 5000; SELECT @r", conn, tx))
        {
            cmd.Parameters.Add("@n", System.Data.SqlDbType.NVarChar, 255).Value = name;
            if (System.Convert.ToInt32(cmd.ExecuteScalar()) < 0) throw new ApiException(503, Api.Err("Sunucu şu an yoğun. Birkaç saniye sonra tekrar dene."));
        }
    }
}
