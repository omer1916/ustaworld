<%@ WebHandler Language="C#" Class="DataHandler" %>
// Ustaworld · paylaşılan içerik API'si: /api/data.ashx?op=state | post | post-edit | post-delete | like | join | leave | rsvp | upload-url
//   | event-create | event-edit | event-delete | event-social (topluluk yetkilileri; Events.cs)
//   | admin-overview | admin-users | admin-advisor (yalnızca site yöneticisi; Admin.cs)
//   | member-decide | mod-set | lead-assign | event-decide (topluluk yetkilileri; yetki Teams.cs'te denetlenir)
//   | item-save | item-act | item-del | ad-hit | sponsor-add (ihtiyaç, ilan, reklam, proje, eğitim, etiket, şikâyet…; Items.cs)
//   | follow | follower-remove | block | people | person | prefs-set | photo-set | notices-read (People.cs)
//   | poll | chat-send | chat-older | chat-read | chat-mute (mesajlar; Chat.cs)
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
            // Gövde, veritabanı bağlantısı açılmadan okunur: yavaş gönderilen istek bağlantı tutamaz
            Dictionary<string, object> body = null;
            if (op != "state") { Api.RequireWrite(ctx); body = Api.ReadBody(ctx); }
            Schema.Ensure();
            object result;
            using (SqlConnection conn = Db.Open())
            {
                Access.Load(conn);
                if (op == "state") result = Social.State(ctx, conn);
                else
                {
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
                        case "event-create": result = EventStore.Create(ctx, conn, body); break;
                        case "event-edit": result = EventStore.Edit(ctx, conn, body); break;
                        case "event-delete": result = EventStore.Delete(ctx, conn, body); break;
                        case "event-social": result = EventStore.SocialSet(ctx, conn, body); break;
                        case "admin-overview": result = Admin.Overview(ctx, conn); break;
                        case "admin-files": result = Admin.Files(ctx, conn); break;
                        case "admin-users": result = Admin.Users(ctx, conn, body); break;
                        case "admin-user": result = Admin.UserInfo(ctx, conn, body); break;
                        case "admin-profile": result = Admin.ProfileSet(ctx, conn, body); break;
                        case "admin-set": result = Admin.AdminSet(ctx, conn, body); break;
                        case "admin-access-save": result = Admin.AccessSave(ctx, conn, body); break;
                        case "admin-access-ok": result = Admin.AccessApprove(ctx, conn, body); break;
                        case "admin-user-del": result = Admin.UserDelete(ctx, conn, body); break;
                        case "admin-communities": result = Admin.Communities(ctx, conn); break;
                        case "admin-community": result = Admin.Community(ctx, conn, body); break;
                        case "admin-stats": result = Stats.Get(ctx, conn, body); break;
                        case "event-staff": result = EventStore.StaffSet(ctx, conn, body); break;
                        case "admin-sponsors": result = Admin.Sponsors(ctx, conn); break;
                        case "admin-advisor": result = Admin.AdvisorSet(ctx, conn, body); break;
                        case "item-save": result = Items.Save(ctx, conn, body); break;
                        case "item-act": result = Items.Act(ctx, conn, body); break;
                        case "item-edit": result = Items.AdminEdit(ctx, conn, body); break;
                        case "item-del": result = Items.Delete(ctx, conn, body); break;
                        case "ad-hit": result = Items.AdHit(ctx, conn, body); break;
                        case "sponsor-add": result = Items.SponsorAdd(ctx, conn, body); break;
                        case "follow": result = People.Follow(ctx, conn, body); break;
                        case "follower-remove": result = People.FollowerRemove(ctx, conn, body); break;
                        case "block": result = People.Block(ctx, conn, body); break;
                        case "people": result = People.Search(ctx, conn, body); break;
                        case "person": result = People.One(ctx, conn, body); break;
                        case "prefs-set": result = People.PrefsSet(ctx, conn, body); break;
                        case "photo-set": result = People.PhotoSet(ctx, conn, body); break;
                        case "notices-read": result = People.NoticesRead(ctx, conn, body); break;
                        case "poll": result = Chat.Poll(ctx, conn, body); break;
                        case "chat-send": result = Chat.Send(ctx, conn, body); break;
                        case "chat-older": result = Chat.Older(ctx, conn, body); break;
                        case "chat-read": result = Chat.Read(ctx, conn, body); break;
                        case "chat-mute": result = Chat.Mute(ctx, conn, body); break;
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
