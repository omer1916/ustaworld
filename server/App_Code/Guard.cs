// Ustaworld · aşırı kullanım koruması: hatalı giriş kilidi, istek sınırları, şifre özeti kuyruğu
// Sayaçlar bellektedir ve uygulama yeniden başlayınca sıfırlanır; kalıcı veri değildir.
//  - Giriş kilidi "hesap + bağlantı adresi" çiftine uygulanır: bir başkası senin hesabını kilitleyemez.
//  - Deneme, şifre denetlenmeden ÖNCE sayılır: aynı anda gönderilen istekler sınırı aşamaz.
//  - Kampüs ağında çok kişi aynı adresi paylaşır; adres başına sınırlar bu yüzden geniş tutuldu.
using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Web;

public static class Guard
{
    private const int LockAfter = 5;
    private const int LockSeconds = 30;
    private const int LockMaxSeconds = 15 * 60;
    private const int MaxKeys = 50000;

    private sealed class Attempt { public int Fails, Locks; public DateTime Until, Seen; }
    private sealed class Window { public int Count; public DateTime Ends; }

    private static readonly object Gate = new object();
    private static readonly Dictionary<string, Attempt> Attempts = new Dictionary<string, Attempt>();
    private static readonly Dictionary<string, Window> Windows = new Dictionary<string, Window>();

    // İstemci adresi. IPv6'da tek kişi milyarlarca adres kullanabildiği için ilk 64 bit esas alınır.
    public static string Client(HttpContext ctx)
    {
        IPAddress ip;
        if (!IPAddress.TryParse(ctx.Request.UserHostAddress ?? "", out ip)) return "?";
        if (ip.AddressFamily != AddressFamily.InterNetworkV6) return ip.ToString();
        return BitConverter.ToString(ip.GetAddressBytes(), 0, 8);
    }

    /* ---------- istek sınırı: anahtar başına, süre içinde en fazla max ---------- */
    private static ApiException TooMany(double seconds)
    {
        int s = Math.Max(1, (int)Math.Ceiling(seconds));
        return new ApiException(429, Api.Err("Çok fazla deneme yapıldı. " + (s >= 90 ? (int)Math.Ceiling(s / 60.0) + " dakika" : s + " saniye") + " sonra tekrar dene."));
    }

    public static void Limit(string key, int max, int seconds)
    {
        DateTime now = DateTime.UtcNow;
        lock (Gate)
        {
            Trim(now);
            Window w;
            if (!Windows.TryGetValue(key, out w) || w.Ends <= now) Windows[key] = w = new Window { Ends = now.AddSeconds(seconds) };
            if (w.Count >= max) throw TooMany((w.Ends - now).TotalSeconds);
            w.Count++;
        }
    }

    public static void Refund(string key)
    {
        lock (Gate) { Window w; if (Windows.TryGetValue(key, out w) && w.Count > 0) w.Count--; }
    }

    /* ---------- şifre denemesi ----------
       Dönen değer: bu deneme de hatalıysa kalan hak (0 ise kilit başladı). Doğru şifrede Success çağrılır. */
    public static int Try(string key)
    {
        DateTime now = DateTime.UtcNow;
        lock (Gate)
        {
            Trim(now);
            Attempt a;
            if (!Attempts.TryGetValue(key, out a)) Attempts[key] = a = new Attempt();
            if (a.Until > now) throw TooMany((a.Until - now).TotalSeconds);
            a.Seen = now;
            a.Fails++;
            if (a.Fails < LockAfter) return LockAfter - a.Fails;
            a.Fails = 0;
            a.Locks = Math.Min(a.Locks + 1, 10);
            a.Until = now.AddSeconds(Math.Min(LockSeconds * Math.Pow(2, a.Locks - 1), LockMaxSeconds));   // her kilitte süre ikiye katlanır
            return 0;
        }
    }

    public static void Success(string key) { lock (Gate) { Attempts.Remove(key); } }

    // Gate içindeyken çağrılır: süresi geçenleri at, bellek sınırsız büyümesin
    private static DateTime nextTrim;
    private static void Trim(DateTime now)
    {
        if (now < nextTrim && Attempts.Count < MaxKeys && Windows.Count < MaxKeys) return;
        nextTrim = now.AddMinutes(5);
        List<string> old = new List<string>();
        foreach (KeyValuePair<string, Attempt> kv in Attempts) if (kv.Value.Until <= now && kv.Value.Seen < now.AddHours(-1)) old.Add(kv.Key);
        foreach (string k in old) Attempts.Remove(k);
        old.Clear();
        foreach (KeyValuePair<string, Window> kv in Windows) if (kv.Value.Ends <= now) old.Add(kv.Key);
        foreach (string k in old) Windows.Remove(k);
        if (Attempts.Count >= MaxKeys) Attempts.Clear();
        if (Windows.Count >= MaxKeys) Windows.Clear();
    }

    /* ---------- şifre özeti: pahalı işlem, aynı anda sınırlı sayıda ve veritabanı bağlantısı tutulmadan ---------- */
    private static readonly SemaphoreSlim Slots = new SemaphoreSlim(Math.Max(2, Environment.ProcessorCount));

    private static T Costly<T>(SqlConnection conn, Func<T> work)
    {
        conn.Close();                                  // bağlantı havuza döner; özet hesaplanırken başkaları kullanabilir
        if (!Slots.Wait(5000)) throw new ApiException(503, Api.Err("Sunucu şu an yoğun. Birkaç saniye sonra tekrar dene."));
        T result;
        try { result = work(); }
        finally { Slots.Release(); }
        conn.Open();
        return result;
    }

    public static string Hash(SqlConnection conn, string password)
    {
        return Costly<string>(conn, delegate { return Passwords.Hash(password); });
    }

    public static bool Verify(SqlConnection conn, string password, string stored)
    {
        return Costly<bool>(conn, delegate { return Passwords.Verify(password, stored); });
    }
}
