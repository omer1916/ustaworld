<%@ WebHandler Language="C#" Class="AuthHandler" %>
// Ustaworld · hesap API'si: /api/auth.ashx?op=me | register | login | logout | change-password | profile | delete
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
            Schema.Ensure();
            object result;
            using (SqlConnection conn = Db.Open())
            {
                if (op == "me")
                {
                    int id = Api.RequireUser(ctx, conn);
                    Accounts.User u = Accounts.ById(conn, id);
                    if (u == null) throw new ApiException(401, Api.Err("Oturum bulunamadı. Tekrar giriş yap."));
                    result = Accounts.Ok(u);
                }
                else
                {
                    Api.RequireWrite(ctx);
                    Dictionary<string, object> body = Api.ReadBody(ctx);
                    switch (op)
                    {
                        case "register": result = Accounts.Register(ctx, conn, body); break;
                        case "login": result = Accounts.Login(ctx, conn, body); break;
                        case "logout":
                            Accounts.EndSession(ctx, conn);
                            Dictionary<string, object> r = new Dictionary<string, object>();
                            r["ok"] = true;
                            result = r;
                            break;
                        case "change-password": result = Accounts.ChangePassword(ctx, conn, body); break;
                        case "profile": result = Accounts.UpdateProfile(ctx, conn, body); break;
                        case "delete": result = Accounts.Delete(ctx, conn); break;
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
