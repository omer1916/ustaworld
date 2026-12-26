// Ustaworld · hashtag ve ilgi alanları, yönetici panelinin İstatistik sekmesi
// Yalnızca toplamlar döner: kimin ne seçtiği ya da yazdığı gösterilmez. Hashtagler sadece herkese açık paylaşımlardan sayılır.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Web;

public static class Stats
{
    private const int MaxInterests = 12;
    private const int Scan = 5000;                       // en çok bu kadar paylaşım ve tercih kaydı taranır
    private static readonly Regex RxHash = new Regex(@"#([\p{L}\p{N}_]{2,40})");
    private static readonly Regex RxInterest = new Regex(@"\A[\p{L}\p{N}_]{2,30}\z");
    private static readonly CultureInfo Tr = new CultureInfo("tr-TR");

    // "#Eğitim" ile "#egitim" aynı sayılır (tarayıcıdaki K.fold ile aynı kural)
    private static string Fold(string s)
    {
        StringBuilder b = new StringBuilder();
        foreach (char c in s.ToLower(Tr)) { int i = "çğıöşüâîû".IndexOf(c); b.Append(i < 0 ? c : "cgiosuaiu"[i]); }
        return b.ToString();
    }

    public static List<string> Interests(IEnumerable<object> src)
    {
        List<string> list = new List<string>(), keys = new List<string>();
        foreach (object o in src)
        {
            string s = (o as string ?? "").Trim().TrimStart('#').ToLower(Tr);
            if (!RxInterest.IsMatch(s) || keys.Contains(Fold(s)) || list.Count >= MaxInterests) continue;
            list.Add(s); keys.Add(Fold(s));
        }
        return list;
    }

    private sealed class Tally
    {
        private readonly Dictionary<string, Dictionary<string, object>> by = new Dictionary<string, Dictionary<string, object>>();
        public void Add(string name, int likes)
        {
            Dictionary<string, object> x;
            string k = Fold(name);
            if (!by.TryGetValue(k, out x)) { by[k] = x = new Dictionary<string, object>(); x["tag"] = name.ToLower(Tr); x["n"] = 0; x["likes"] = 0; }
            x["n"] = (int)x["n"] + 1; x["likes"] = (int)x["likes"] + likes;
        }
        public List<Dictionary<string, object>> Top(int n)
        {
            List<Dictionary<string, object>> l = new List<Dictionary<string, object>>(by.Values);
            l.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                int c = ((int)b["n"]).CompareTo((int)a["n"]);
                if (c == 0) c = ((int)b["likes"]).CompareTo((int)a["likes"]);
                return c != 0 ? c : string.CompareOrdinal((string)a["tag"], (string)b["tag"]);
            });
            if (l.Count > n) l.RemoveRange(n, l.Count - n);
            return l;
        }
    }

    // Günlük sayılar Türkiye saatine göredir. Önceki dönem yalnızca karşılaştırma içindir.
    private static readonly string[] Names = { "users", "posts", "joins", "regs" };
    private static readonly string[] Tables = { "dbo.Users", "dbo.Posts", "dbo.Memberships WHERE Status = 'member' AND", "dbo.EventRsvps WHERE Status IN ('going', 'pending') AND" };

    public static object Get(HttpContext ctx, SqlConnection conn, Dictionary<string, object> d)
    {
        int me = Api.RequireUser(ctx, conn);
        if (!Teams.Can(conn, me, "look")) throw new ApiException(403, Api.Err("Bu bölüm yalnızca site yöneticisine açık."));
        Guard.Limit("stats:" + me, 60, 60);
        int days;
        if (!int.TryParse(Api.Str(d, "days"), out days) || (days != 7 && days != 90)) days = 30;
        DateTime today = DateTime.UtcNow.AddHours(3).Date, from = today.AddDays(1 - days);

        Dictionary<string, object> series = new Dictionary<string, object>(), before = new Dictionary<string, object>();
        for (int i = 0; i < Names.Length; i++)
        {
            int[] now = new int[days]; int old = 0;
            string src = Tables[i] + (Tables[i].EndsWith("AND") ? "" : " WHERE");
            using (SqlCommand cmd = new SqlCommand("SELECT CAST(DATEADD(HOUR, 3, CreatedAt) AS DATE), COUNT(*) FROM " + src + " CreatedAt >= @f GROUP BY CAST(DATEADD(HOUR, 3, CreatedAt) AS DATE)", conn))
            {
                cmd.Parameters.Add("@f", SqlDbType.DateTime2).Value = from.AddDays(-days).AddHours(-3);
                using (SqlDataReader rd = cmd.ExecuteReader())
                    while (rd.Read())
                    {
                        int k = (int)(rd.GetDateTime(0) - from).TotalDays;
                        if (k >= 0 && k < days) now[k] = rd.GetInt32(1); else if (k < 0) old += rd.GetInt32(1);
                    }
            }
            series[Names[i]] = now; before[Names[i]] = old;
        }

        Tally tags = new Tally();
        using (SqlCommand cmd = new SqlCommand("SELECT TOP (" + Scan + ") p.Text, (SELECT COUNT(*) FROM dbo.PostLikes l WHERE l.PostId = p.Id) FROM dbo.Posts p " +
            "WHERE p.Visibility = N'Herkese açık' AND p.Text LIKE N'%#%' AND p.CreatedAt >= @f ORDER BY p.Id DESC", conn))
        {
            cmd.Parameters.Add("@f", SqlDbType.DateTime2).Value = from.AddHours(-3);
            using (SqlDataReader rd = cmd.ExecuteReader())
                while (rd.Read())
                {
                    List<string> seen = new List<string>();
                    foreach (Match m in RxHash.Matches(rd.GetString(0)))
                        if (!seen.Contains(Fold(m.Groups[1].Value))) { seen.Add(Fold(m.Groups[1].Value)); tags.Add(m.Groups[1].Value, rd.GetInt32(1)); }
                }
        }

        Tally likes = new Tally(); int chosen = 0;
        using (SqlCommand cmd = new SqlCommand("SELECT TOP (" + Scan + ") Data FROM dbo.Prefs WHERE Data LIKE N'%\"interests\"%' ORDER BY UserId DESC", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read())
            {
                List<string> l = Interests(Items.Seq((Dictionary<string, object>)Teams.ParseAnswers(rd.GetString(0)), "interests"));
                if (l.Count > 0) chosen++;
                foreach (string s in l) likes.Add(s, 0);
            }

        Dictionary<string, object> r = new Dictionary<string, object>();
        r["ok"] = true; r["days"] = days; r["from"] = from.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        r["series"] = series; r["before"] = before; r["tags"] = tags.Top(15); r["interests"] = likes.Top(15); r["chosen"] = chosen;
        r["kinds"] = Group(conn, "CASE WHEN EduKind = 'sponsor' THEN N'Sponsor' WHEN EduKind = 'personel' THEN N'Akademisyen ve personel' WHEN Grad = 1 THEN N'Mezun' ELSE N'Öğrenci' END", "1 = 1");
        r["depts"] = Group(conn, "Dept", "Dept <> '' AND EduKind <> 'sponsor'");
        return r;
    }

    private static List<object> Group(SqlConnection conn, string col, string where)
    {
        List<object> l = new List<object>();
        using (SqlCommand cmd = new SqlCommand("SELECT TOP 10 x.K, COUNT(*) FROM (SELECT " + col + " AS K FROM dbo.Users WHERE " + where + ") x GROUP BY x.K ORDER BY COUNT(*) DESC, x.K", conn))
        using (SqlDataReader rd = cmd.ExecuteReader())
            while (rd.Read()) l.Add(new object[] { rd.GetString(0), rd.GetInt32(1) });
        return l;
    }
}
