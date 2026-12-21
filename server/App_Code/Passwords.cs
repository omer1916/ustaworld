// Ustaworld · şifre özeti ve rastgele belirteçler
// Şifre hiçbir yerde düz metin saklanmaz: PBKDF2-HMAC-SHA256, 16 bayt rastgele tuz, 210.000 tur.
// Saklanan biçim: pbkdf2-sha256$<tur>$<tuz base64>$<özet base64>
// PBKDF2 elle yazıldı: .NET Framework'ün eski sürümlerindeki Rfc2898DeriveBytes yalnızca SHA-1 kullanır.
using System;
using System.Security.Cryptography;
using System.Text;

public static class Passwords
{
    public const int Iterations = 210000;
    private const int SaltBytes = 16;
    private const int HashBytes = 32;
    private static readonly RandomNumberGenerator Rng = RandomNumberGenerator.Create();

    public static byte[] RandomBytes(int n)
    {
        byte[] b = new byte[n];
        lock (Rng) { Rng.GetBytes(b); }
        return b;
    }

    public static string Hash(string password)
    {
        byte[] salt = RandomBytes(SaltBytes);
        byte[] hash = Pbkdf2(Encoding.UTF8.GetBytes(password), salt, Iterations, HashBytes);
        return "pbkdf2-sha256$" + Iterations + "$" + Convert.ToBase64String(salt) + "$" + Convert.ToBase64String(hash);
    }

    // Kullanıcı bulunamadığında da aynı süre harcansın diye karşılaştırılacak sahte özet
    private static readonly string Dummy = Hash(Convert.ToBase64String(RandomBytes(18)));

    public static bool Verify(string password, string stored)
    {
        if (string.IsNullOrEmpty(stored)) stored = Dummy;
        string[] p = stored.Split('$');
        if (p.Length != 4 || p[0] != "pbkdf2-sha256") return false;
        int iter;
        if (!int.TryParse(p[1], out iter) || iter < 1000 || iter > 5000000) return false;
        byte[] salt, expected;
        try { salt = Convert.FromBase64String(p[2]); expected = Convert.FromBase64String(p[3]); }
        catch (FormatException) { return false; }
        byte[] actual = Pbkdf2(Encoding.UTF8.GetBytes(password), salt, iter, expected.Length);
        return FixedTimeEquals(actual, expected);
    }

    public static bool NeedsRehash(string stored)
    {
        string[] p = (stored ?? "").Split('$');
        int iter;
        return p.Length != 4 || p[0] != "pbkdf2-sha256" || !int.TryParse(p[1], out iter) || iter < Iterations;
    }

    public static bool FixedTimeEquals(byte[] a, byte[] b)
    {
        if (a == null || b == null) return false;
        int diff = a.Length ^ b.Length;
        for (int i = 0; i < a.Length && i < b.Length; i++) diff |= a[i] ^ b[i];
        return diff == 0;
    }

    public static string Sha256Hex(string s)
    {
        using (SHA256 sha = SHA256.Create())
        {
            byte[] h = sha.ComputeHash(Encoding.UTF8.GetBytes(s));
            StringBuilder sb = new StringBuilder(64);
            foreach (byte x in h) sb.Append(x.ToString("x2"));
            return sb.ToString();
        }
    }

    public static string NewToken()
    {
        return Convert.ToBase64String(RandomBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    // RFC 8018 PBKDF2, PRF = HMAC-SHA256
    private static byte[] Pbkdf2(byte[] password, byte[] salt, int iterations, int length)
    {
        using (HMACSHA256 hmac = new HMACSHA256(password))
        {
            int blocks = (length + 31) / 32;
            byte[] output = new byte[length];
            byte[] input = new byte[salt.Length + 4];
            Buffer.BlockCopy(salt, 0, input, 0, salt.Length);
            for (int block = 1; block <= blocks; block++)
            {
                input[salt.Length] = (byte)(block >> 24);
                input[salt.Length + 1] = (byte)(block >> 16);
                input[salt.Length + 2] = (byte)(block >> 8);
                input[salt.Length + 3] = (byte)block;
                byte[] u = hmac.ComputeHash(input);
                byte[] t = (byte[])u.Clone();
                for (int i = 1; i < iterations; i++)
                {
                    u = hmac.ComputeHash(u);
                    for (int j = 0; j < t.Length; j++) t[j] ^= u[j];
                }
                int offset = (block - 1) * 32;
                Buffer.BlockCopy(t, 0, output, offset, Math.Min(32, length - offset));
            }
            return output;
        }
    }
}
