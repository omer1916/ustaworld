// Ustaworld · veritabanı şeması
// Tablolar yoksa ilk API isteğinde oluşturulur (her uygulama başlangıcında bir kez kontrol edilir).
// Herkese açık bir "kurulum" adresi yoktur; şema yalnızca sunucu kodunun içinden kurulur.
using System.Data.SqlClient;

public static class Schema
{
    private static readonly object Gate = new object();
    private static bool ready;

    private const string Sql = @"
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Users (
    Id            INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Users PRIMARY KEY,
    Username      NVARCHAR(20)  NOT NULL,
    Email         NVARCHAR(254) NOT NULL,
    Name          NVARCHAR(40)  NOT NULL,
    City          NVARCHAR(30)  NOT NULL CONSTRAINT DF_Users_City DEFAULT N'',
    Dept          NVARCHAR(60)  NOT NULL CONSTRAINT DF_Users_Dept DEFAULT N'',
    Phone         NVARCHAR(20)  NOT NULL CONSTRAINT DF_Users_Phone DEFAULT N'',
    Role          VARCHAR(20)   NOT NULL,
    EduKind       VARCHAR(10)   NOT NULL,
    StudentNo     VARCHAR(15)   NOT NULL CONSTRAINT DF_Users_StudentNo DEFAULT '',
    Grad          BIT           NOT NULL CONSTRAINT DF_Users_Grad DEFAULT 0,
    GradYear      VARCHAR(4)    NOT NULL CONSTRAINT DF_Users_GradYear DEFAULT '',
    Club          VARCHAR(40)   NOT NULL CONSTRAINT DF_Users_Club DEFAULT '',
    Note          NVARCHAR(300) NOT NULL CONSTRAINT DF_Users_Note DEFAULT N'',
    PasswordHash  VARCHAR(200)  NOT NULL,
    EmailVerified BIT           NOT NULL CONSTRAINT DF_Users_EmailVerified DEFAULT 0,
    FailedCount   INT           NOT NULL CONSTRAINT DF_Users_FailedCount DEFAULT 0,
    LockCount     INT           NOT NULL CONSTRAINT DF_Users_LockCount DEFAULT 0,
    LockUntil     DATETIME2     NULL,
    CreatedAt     DATETIME2     NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT SYSUTCDATETIME(),
    LastLoginAt   DATETIME2     NULL,
    PrevLoginAt   DATETIME2     NULL,
    PwChangedAt   DATETIME2     NULL
  );
  CREATE UNIQUE INDEX UX_Users_Username ON dbo.Users (Username);
  CREATE UNIQUE INDEX UX_Users_Email ON dbo.Users (Email);
END;
IF OBJECT_ID(N'dbo.Sessions', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Sessions (
    TokenHash CHAR(64)  NOT NULL CONSTRAINT PK_Sessions PRIMARY KEY,
    UserId    INT       NOT NULL CONSTRAINT FK_Sessions_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Sessions_CreatedAt DEFAULT SYSUTCDATETIME(),
    ExpiresAt DATETIME2 NOT NULL,
    Remember  BIT       NOT NULL CONSTRAINT DF_Sessions_Remember DEFAULT 0
  );
  CREATE INDEX IX_Sessions_UserId ON dbo.Sessions (UserId);
  CREATE INDEX IX_Sessions_ExpiresAt ON dbo.Sessions (ExpiresAt);
END;";

    public static void Ensure()
    {
        if (ready) return;
        lock (Gate)
        {
            if (ready) return;
            using (SqlConnection conn = Db.Open())
            using (SqlCommand cmd = new SqlCommand(Sql, conn))
            {
                cmd.ExecuteNonQuery();
            }
            ready = true;
        }
    }
}
