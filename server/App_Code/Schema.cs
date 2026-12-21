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
END;
IF OBJECT_ID(N'dbo.Posts', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Posts (
    Id         INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Posts PRIMARY KEY,
    UserId     INT            NOT NULL CONSTRAINT FK_Posts_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    Community  VARCHAR(40)    NOT NULL CONSTRAINT DF_Posts_Community DEFAULT '',
    Visibility NVARCHAR(20)   NOT NULL,
    Text       NVARCHAR(2000) NOT NULL,
    Location   NVARCHAR(80)   NOT NULL CONSTRAINT DF_Posts_Location DEFAULT N'',
    Feeling    NVARCHAR(40)   NOT NULL CONSTRAINT DF_Posts_Feeling DEFAULT N'',
    CreatedAt  DATETIME2      NOT NULL CONSTRAINT DF_Posts_CreatedAt DEFAULT SYSUTCDATETIME(),
    EditedAt   DATETIME2      NULL
  );
  CREATE INDEX IX_Posts_CreatedAt ON dbo.Posts (CreatedAt DESC);
  CREATE INDEX IX_Posts_UserId ON dbo.Posts (UserId);
END;
IF OBJECT_ID(N'dbo.PostLikes', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PostLikes (
    PostId    INT       NOT NULL CONSTRAINT FK_PostLikes_Posts REFERENCES dbo.Posts (Id) ON DELETE CASCADE,
    UserId    INT       NOT NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_PostLikes_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_PostLikes PRIMARY KEY (PostId, UserId)
  );
END;
IF OBJECT_ID(N'dbo.Memberships', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Memberships (
    UserId    INT         NOT NULL CONSTRAINT FK_Memberships_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    Community VARCHAR(40) NOT NULL,
    Status    VARCHAR(10) NOT NULL,
    CreatedAt DATETIME2   NOT NULL CONSTRAINT DF_Memberships_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Memberships PRIMARY KEY (UserId, Community)
  );
  CREATE INDEX IX_Memberships_Community ON dbo.Memberships (Community, Status);
END;
IF OBJECT_ID(N'dbo.EventRsvps', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.EventRsvps (
    UserId    INT         NOT NULL CONSTRAINT FK_EventRsvps_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    EventId   VARCHAR(24) NOT NULL,
    Status    VARCHAR(10) NOT NULL,
    CreatedAt DATETIME2   NOT NULL CONSTRAINT DF_EventRsvps_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_EventRsvps PRIMARY KEY (UserId, EventId)
  );
  CREATE INDEX IX_EventRsvps_EventId ON dbo.EventRsvps (EventId, Status);
END;
IF COL_LENGTH(N'dbo.Posts', N'Media') IS NULL
  ALTER TABLE dbo.Posts ADD Media NVARCHAR(1000) NOT NULL CONSTRAINT DF_Posts_Media DEFAULT N'';
IF OBJECT_ID(N'dbo.Uploads', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Uploads (
    ObjectKey VARCHAR(100) NOT NULL CONSTRAINT PK_Uploads PRIMARY KEY,
    UserId    INT          NOT NULL,
    Size      BIGINT       NOT NULL,
    PostId    INT          NULL,
    CreatedAt DATETIME2    NOT NULL CONSTRAINT DF_Uploads_CreatedAt DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_Uploads_UserId ON dbo.Uploads (UserId, CreatedAt);
END;
IF OBJECT_ID(N'dbo.CommunityRoles', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CommunityRoles (
    UserId    INT         NOT NULL CONSTRAINT FK_CommunityRoles_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    Community VARCHAR(40) NOT NULL,
    Role      VARCHAR(10) NOT NULL,
    CreatedAt DATETIME2   NOT NULL CONSTRAINT DF_CommunityRoles_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_CommunityRoles PRIMARY KEY (UserId, Community)
  );
  CREATE INDEX IX_CommunityRoles_Community ON dbo.CommunityRoles (Community, Role);
END;
IF COL_LENGTH(N'dbo.EventRsvps', N'Answers') IS NULL
  ALTER TABLE dbo.EventRsvps ADD Answers NVARCHAR(4000) NOT NULL CONSTRAINT DF_EventRsvps_Answers DEFAULT N'';
IF COL_LENGTH(N'dbo.EventRsvps', N'DecidedAt') IS NULL
  ALTER TABLE dbo.EventRsvps ADD DecidedAt DATETIME2 NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Uploads_Orphans' AND object_id = OBJECT_ID(N'dbo.Uploads'))
  CREATE INDEX IX_Uploads_Orphans ON dbo.Uploads (CreatedAt) WHERE PostId IS NULL;";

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
