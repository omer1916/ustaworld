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
}
