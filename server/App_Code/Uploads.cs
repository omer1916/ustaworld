// Ustaworld · fotoğraf kayıtları: yükleme izni, kota ve silme
// Silinen fotoğrafın satırı hemen yok olmaz: yükleme adresi 10 dakika daha geçerli olduğundan, dosya hem hemen hem de
// adres geçersizleştikten sonra bir kez daha silinir. Satır o ana kadar kotada, bir gün dolana kadar da günlük sayıda kalır;
// böylece "yükle, sil, yeniden yükle" ile sınırlar aşılamaz ve depoda sahipsiz dosya kalmaz.
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Threading;

public static class Uploads
{
    private const int PerDay = 60;
    private const int Unattached = 18;                              // henüz gönderiye eklenmemiş, aynı anda en fazla
    public const long StorageLimit = 9500L * 1024 * 1024;          // R2 ücretsiz 10 GB'ın altında kal
    private const int Batch = 20;
    private static readonly Regex RxKey = new Regex(@"\Ap/[0-9]{1,10}/[0-9]{6}/[A-Za-z0-9_-]{43}\.(jpg|png|webp|gif|pdf)\z");
    // Gönderiye bağlı olmayan dosyaların sahibi: kişinin kendisi (profil, belge, mesaj, şikâyet) ya da topluluk (logo, kapak)
    public const int OfUser = -2000000000, OfCommunity = -2000000001;

    // Sonuna WHERE eklenerek kullanılır
    public const string MarkSql = "UPDATE dbo.Uploads SET DeletedAt = SYSUTCDATETIME(), PostId = NULL";

    public static bool IsKey(string k) { return IsFile(k) && !IsPdf(k); }
    public static bool IsFile(string k) { return k != null && RxKey.IsMatch(k); }
    public static bool IsPdf(string k) { return k != null && k.EndsWith(".pdf"); }

    /* ---------- yükleme izni: kota denetimi ve kayıt tek işlemde ---------- */
    public static string Reserve(SqlConnection conn, int me, string ext, long size)
    {
        string key = "p/" + me + "/" + DateTime.UtcNow.ToString("yyyyMM") + "/" + Passwords.NewToken() + "." + ext;
        using (SqlTransaction tx = conn.BeginTransaction())
        {
            Db.Lock(conn, tx, "uw-upload");
            using (SqlCommand cmd = new SqlCommand(
                "SELECT (SELECT COUNT(*) FROM dbo.Uploads WHERE UserId = @me AND CreatedAt > DATEADD(DAY, -1, SYSUTCDATETIME())), " +
                "(SELECT COUNT(*) FROM dbo.Uploads WHERE UserId = @me AND PostId IS NULL AND DeletedAt IS NULL), " +
                "(SELECT ISNULL(SUM(Size), 0) FROM dbo.Uploads)", conn, tx))
            {
                cmd.Parameters.AddWithValue("@me", me);
                using (SqlDataReader rd = cmd.ExecuteReader())
                {
                    rd.Read();
                    if (rd.GetInt32(0) >= PerDay) throw new ApiException(429, Api.Err("Bir günde en fazla " + PerDay + " fotoğraf yükleyebilirsin."));
                    if (rd.GetInt32(1) >= Unattached) throw new ApiException(429, Api.Err("Paylaşılmamış çok fazla fotoğrafın var. İki saat sonra tekrar dene."));
                    if (rd.GetInt64(2) + size > StorageLimit) throw new ApiException(507, Api.Err("Fotoğraf deposu doldu. Site yöneticisine haber ver."));
                }
            }
            using (SqlCommand cmd = new SqlCommand("INSERT INTO dbo.Uploads (ObjectKey, UserId, Size) VALUES (@k, @me, @s)", conn, tx))
            {
                cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = key;
                cmd.Parameters.AddWithValue("@me", me);
                cmd.Parameters.AddWithValue("@s", size);
                cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        return key;
    }

    // Fotoğrafı gönderiye bağla; kullanıcının kendi, kullanılmamış ve silinmemiş yüklemesi değilse false
    public static bool Attach(SqlConnection conn, SqlTransaction tx, int me, string key, int postId)
    {
        using (SqlCommand cmd = new SqlCommand(
            "UPDATE dbo.Uploads SET PostId = @id WHERE ObjectKey = @k AND UserId = @me AND PostId IS NULL AND DeletedAt IS NULL", conn, tx))
        {
            cmd.Parameters.AddWithValue("@id", postId);
            cmd.Parameters.AddWithValue("@me", me);
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = key;
            return cmd.ExecuteNonQuery() == 1;
        }
    }

    public static void Remove(SqlConnection conn, string key)
    {
        using (SqlCommand cmd = new SqlCommand(MarkSql + " WHERE ObjectKey = @k AND DeletedAt IS NULL", conn))
        {
            cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = key;
            cmd.ExecuteNonQuery();
        }
    }

    /* ---------- arka plan temizliği: isteği bekletmez, aynı anda yalnızca bir tane çalışır ---------- */
    private static int running;
    private static long nextIdle;

    public static void Sweep()
    {
        if (!R2.Configured || Interlocked.CompareExchange(ref running, 1, 0) != 0) return;
        ThreadPool.QueueUserWorkItem(delegate
        {
            try { Work(); }
            catch (Exception) { /* bir sonraki temizlikte yeniden denenir */ }
            finally { Interlocked.Exchange(ref running, 0); }
        });
    }

    // Akış açılırken en fazla 10 dakikada bir
    public static void SweepIdle()
    {
        long now = DateTime.UtcNow.Ticks, next = Interlocked.Read(ref nextIdle);
        if (now < next || Interlocked.CompareExchange(ref nextIdle, now + TimeSpan.FromMinutes(10).Ticks, next) != next) return;
        Sweep();
    }

    private static void Work()
    {
        using (SqlConnection conn = Db.Open())
        using (SqlCommand cmd = new SqlCommand("DELETE TOP (2000) FROM dbo.Notices WHERE CreatedAt < DATEADD(DAY, -90, SYSUTCDATETIME()); DELETE TOP (2000) FROM dbo.Items WHERE Kind = 'audit' AND CreatedAt < DATEADD(DAY, -180, SYSUTCDATETIME())", conn)) cmd.ExecuteNonQuery();
        for (int round = 0; round < 100; round++)
        {
            List<string> keys = new List<string>();
            List<bool> last = new List<bool>();
            using (SqlConnection conn = Db.Open())
            {
                // İki saat içinde hiçbir gönderiye eklenmeyen yüklemeler (sayfa kapanmış, gönderiden vazgeçilmiş)
                using (SqlCommand cmd = new SqlCommand(MarkSql + " WHERE PostId IS NULL AND DeletedAt IS NULL AND CreatedAt < DATEADD(HOUR, -2, SYSUTCDATETIME()); " +
                    "DELETE FROM dbo.Uploads WHERE Size = 0 AND CreatedAt < DATEADD(DAY, -1, SYSUTCDATETIME())", conn)) cmd.ExecuteNonQuery();
                using (SqlCommand cmd = new SqlCommand(
                    "SELECT TOP (" + Batch + ") ObjectKey, CASE WHEN DeletedAt < DATEADD(MINUTE, -15, SYSUTCDATETIME()) THEN 1 ELSE 0 END FROM dbo.Uploads " +
                    "WHERE DeletedAt IS NOT NULL AND Size > 0 AND (Tried = 0 OR DeletedAt < DATEADD(MINUTE, -15, SYSUTCDATETIME())) ORDER BY DeletedAt", conn))
                using (SqlDataReader rd = cmd.ExecuteReader())
                    while (rd.Read()) { keys.Add(rd.GetString(0)); last.Add(rd.GetInt32(1) == 1); }
            }
            if (keys.Count == 0) return;
            for (int i = 0; i < keys.Count; i++)
            {
                if (!R2.TryDelete(keys[i])) return;                 // depo yanıt vermiyor: sonra yeniden denenir
                using (SqlConnection conn = Db.Open())
                using (SqlCommand cmd = new SqlCommand("UPDATE dbo.Uploads SET Tried = 1" + (last[i] ? ", Size = 0" : "") + " WHERE ObjectKey = @k", conn))
                {
                    cmd.Parameters.Add("@k", SqlDbType.VarChar, 100).Value = keys[i];
                    cmd.ExecuteNonQuery();
                }
            }
        }
    }
}
