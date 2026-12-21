<%@ WebHandler Language="C#" Class="DataHandler" %>
// Ustaworld · paylaşılan içerik API'si: /api/data.ashx?op=state | post | post-edit | post-delete | like | join | leave | rsvp | upload-url
//   | member-decide | mod-set | lead-assign | event-decide (topluluk yetkilileri; yetki Teams.cs'te denetlenir)
// Okuma (state) GET ile, diğer her şey POST + "X-Ustaworld: 1" başlığıyla yapılır. Hepsi oturum ister.
using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Web;

public class DataHandler : IHttpHandler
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
                if (op == "state") result = Social.State(ctx, conn);
                else
                {
                    Api.RequireWrite(ctx);
                    Dictionary<string, object> body = Api.ReadBody(ctx);
                    switch (op)
                    {
                        case "post": result = Social.CreatePost(ctx, conn, body); break;
                        case "post-edit": result = Social.EditPost(ctx, conn, body); break;
                        case "post-delete": result = Social.DeletePost(ctx, conn, body); break;
                        case "like": result = Social.Like(ctx, conn, body); break;
                        case "join": result = Social.Join(ctx, conn, body); break;
                        case "leave": result = Social.Leave(ctx, conn, body); break;
                        case "rsvp": result = Social.Rsvp(ctx, conn, body); break;
                        case "upload-url": result = Social.UploadUrl(ctx, conn, body); break;
                        case "member-decide": result = Teams.MemberDecide(ctx, conn, body); break;
                        case "mod-set": result = Teams.ModSet(ctx, conn, body); break;
                        case "lead-assign": result = Teams.LeadAssign(ctx, conn, body); break;
                        case "event-decide": result = Teams.EventDecide(ctx, conn, body); break;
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
            Api.Write(ctx, 500, Api.Err("Sunucuda bir sorun oluştu. Biraz sonra tekrar dene."));
        }
    }
}
