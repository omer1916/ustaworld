<%@ WebHandler Language="C#" Class="AuthHandler" %>
// Ustaworld · hesap API'si: /api/auth.ashx?op=me | register | verify | resend | login | forgot | reset | logout | change-password | profile | delete
// Okuma (me) GET ile, diğer her şey POST + "X-Ustaworld: 1" başlığıyla yapılır.
using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Web;

public class AuthHandler : IHttpHandler
{
    public bool IsReusable { get { return true; } }

    public void ProcessRequest(HttpContext ctx)
    {
        Api.Begin(ctx);
        try
        {
            string op = ctx.Request.QueryString["op"] ?? "";
            // Gövde, veritabanı bağlantısı açılmadan okunur: yavaş gönderilen istek bağlantı tutamaz
            Dictionary<string, object> body = null;
            if (op != "me") { Api.RequireWrite(ctx); body = Api.ReadBody(ctx); }
            if (op == "logout") Api.ClearSessionCookie(ctx);   // veritabanına ulaşılamasa da çerez silinir
            Schema.Ensure();
            object result;
            using (SqlConnection conn = Db.Open())
            {
                Access.Load(conn);
                if (op == "me")
                {
                    int id = Api.RequireUser(ctx, conn);
                    Accounts.User u = Accounts.ById(conn, id);
                    if (u == null) throw new ApiException(401, Api.Err("Oturum bulunamadı. Tekrar giriş yap."));
                    result = Accounts.Ok(u);
                }
                else
                {
                    switch (op)
                    {
                        case "register": result = Accounts.Register(ctx, conn, body); break;
                        case "login": result = Accounts.Login(ctx, conn, body); break;
                        case "verify": result = Accounts.Verify(ctx, conn, body); break;
                        case "resend": result = Codes.Resend(ctx, conn, body); break;
                        case "forgot": result = Accounts.Forgot(ctx, conn, body); break;
                        case "reset": result = Accounts.Reset(ctx, conn, body); break;
                        case "logout":
                            Accounts.EndSession(ctx, conn);
                            Dictionary<string, object> r = new Dictionary<string, object>();
                            r["ok"] = true;
                            result = r;
                            break;
                        case "change-password": result = Accounts.ChangePassword(ctx, conn, body); break;
                        case "profile": result = Accounts.UpdateProfile(ctx, conn, body); break;
                        case "delete": result = Accounts.Delete(ctx, conn, body); break;
                        default: throw new ApiException(404, Api.Err("Bilinmeyen işlem."));
                    }
                }
            }
            Api.Write(ctx, 200, result);
        }
        catch (ApiException ex)
        {
            Api.Write(ctx, ex.Status, ex.Body);
        }
        catch (Exception)
        {
            // Ayrıntı dışarı verilmez
            Api.Write(ctx, 500, Api.Err("Sunucuda bir sorun oluştu. Biraz sonra tekrar dene."));
        }
    }
}
