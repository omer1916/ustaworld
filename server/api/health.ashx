<%@ WebHandler Language="C#" Class="Health" %>
// Ustaworld · sağlık kontrolü: sunucu kodu çalışıyor mu, veritabanına bağlanılabiliyor mu?
// Yanıt yalnızca evet/hayır döner; hata ayrıntısı, sürüm ya da bağlantı bilgisi dışarı verilmez.
using System;
using System.Web;
using System.Data.SqlClient;

public class Health : IHttpHandler
{
    public bool IsReusable { get { return true; } }

    public void ProcessRequest(HttpContext ctx)
    {
        ctx.Response.ContentType = "application/json; charset=utf-8";
        ctx.Response.Cache.SetCacheability(HttpCacheability.NoCache);
        bool db = false;
        try
        {
            using (SqlConnection conn = Db.Open())
            using (SqlCommand cmd = new SqlCommand("SELECT 1", conn))
            {
                db = Convert.ToInt32(cmd.ExecuteScalar()) == 1;
            }
        }
        catch (Exception)
        {
            db = false;
        }
        ctx.Response.TrySkipIisCustomErrors = true;   // IIS hata sayfası JSON yanıtın yerine geçmesin
        if (!db) ctx.Response.StatusCode = 503;
        ctx.Response.Write("{\"ok\":true,\"db\":" + (db ? "true" : "false") + "}");
    }
}
