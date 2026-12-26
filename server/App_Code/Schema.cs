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
IF COL_LENGTH(N'dbo.Posts', N'Kind') IS NULL
  ALTER TABLE dbo.Posts ADD Kind VARCHAR(20) NOT NULL CONSTRAINT DF_Posts_Kind DEFAULT '';
IF COL_LENGTH(N'dbo.Posts', N'EventId') IS NULL
  ALTER TABLE dbo.Posts ADD EventId VARCHAR(24) NOT NULL CONSTRAINT DF_Posts_EventId DEFAULT '';
IF OBJECT_ID(N'dbo.Events', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Events (
    Id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Events PRIMARY KEY,
    UserId      INT            NOT NULL,
    Communities VARCHAR(400)   NOT NULL,
    Title       NVARCHAR(80)   NOT NULL,
    Descr       NVARCHAR(2000) NOT NULL,
    Location    NVARCHAR(80)   NOT NULL,
    Link        NVARCHAR(300)  NOT NULL,
    StartAt     DATETIME2      NOT NULL,
    Capacity    INT            NOT NULL,
    MembersOnly BIT            NOT NULL,
    Form        NVARCHAR(MAX)  NOT NULL,
    Social      NVARCHAR(MAX)  NOT NULL,
    Cover       VARCHAR(100)   NOT NULL,
    CreatedAt   DATETIME2      NOT NULL CONSTRAINT DF_Events_CreatedAt DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_Events_StartAt ON dbo.Events (StartAt DESC);
END;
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
IF COL_LENGTH(N'dbo.Uploads', N'DeletedAt') IS NULL
  ALTER TABLE dbo.Uploads ADD DeletedAt DATETIME2 NULL;
IF COL_LENGTH(N'dbo.Uploads', N'Tried') IS NULL
  ALTER TABLE dbo.Uploads ADD Tried BIT NOT NULL CONSTRAINT DF_Uploads_Tried DEFAULT 0;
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
IF OBJECT_ID(N'dbo.SiteAdmins', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.SiteAdmins (
    UserId    INT       NOT NULL CONSTRAINT PK_SiteAdmins PRIMARY KEY CONSTRAINT FK_SiteAdmins_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    ById      INT       NOT NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_SiteAdmins_CreatedAt DEFAULT SYSUTCDATETIME()
  );
END;
IF COL_LENGTH(N'dbo.SiteAdmins', N'Perms') IS NULL ALTER TABLE dbo.SiteAdmins ADD Perms VARCHAR(100) NOT NULL CONSTRAINT DF_SiteAdmins_Perms DEFAULT '';
IF COL_LENGTH(N'dbo.SiteAdmins', N'Tag') IS NULL ALTER TABLE dbo.SiteAdmins ADD Tag VARCHAR(20) NOT NULL CONSTRAINT DF_SiteAdmins_Tag DEFAULT '';
IF OBJECT_ID(N'dbo.Access', N'U') IS NULL
  CREATE TABLE dbo.Access (
    Id      INT           NOT NULL CONSTRAINT PK_Access PRIMARY KEY,
    Draft   NVARCHAR(MAX) NOT NULL,
    Live    NVARCHAR(MAX) NOT NULL,
    Rev     INT           NOT NULL,
    DraftBy INT           NULL,
    DraftAt DATETIME2     NULL,
    LiveBy  INT           NULL,
    LiveAt  DATETIME2     NULL
  );
IF OBJECT_ID(N'dbo.EmailCodes', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.EmailCodes (
    TicketHash CHAR(64)      NOT NULL CONSTRAINT PK_EmailCodes PRIMARY KEY,
    Kind       VARCHAR(10)   NOT NULL,
    Email      NVARCHAR(254) NOT NULL,
    UserId     INT           NOT NULL,
    Data       NVARCHAR(MAX) NOT NULL,
    CodeHash   CHAR(64)      NOT NULL,
    Tries      INT           NOT NULL CONSTRAINT DF_EmailCodes_Tries DEFAULT 0,
    Sends      INT           NOT NULL CONSTRAINT DF_EmailCodes_Sends DEFAULT 1,
    CreatedAt  DATETIME2     NOT NULL CONSTRAINT DF_EmailCodes_CreatedAt DEFAULT SYSUTCDATETIME(),
    ExpiresAt  DATETIME2     NOT NULL
  );
  CREATE INDEX IX_EmailCodes_ExpiresAt ON dbo.EmailCodes (ExpiresAt);
END;
IF COL_LENGTH(N'dbo.EventRsvps', N'Answers') IS NULL
  ALTER TABLE dbo.EventRsvps ADD Answers NVARCHAR(4000) NOT NULL CONSTRAINT DF_EventRsvps_Answers DEFAULT N'';
IF COL_LENGTH(N'dbo.EventRsvps', N'DecidedAt') IS NULL
  ALTER TABLE dbo.EventRsvps ADD DecidedAt DATETIME2 NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Uploads_Orphans' AND object_id = OBJECT_ID(N'dbo.Uploads'))
  CREATE INDEX IX_Uploads_Orphans ON dbo.Uploads (CreatedAt) WHERE PostId IS NULL;";

    // İçerik kayıtları (ihtiyaç, ilan, reklam, proje, eğitim, etiket, şikâyet…), takip, mesaj, bildirim, tercih.
    // Ayrı komutla kurulur; kullanıcı silinince temizliği People.WipeSql yapar.
    private const string Sql2 = @"
IF OBJECT_ID(N'dbo.Items', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Items (
    Id        INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Items PRIMARY KEY,
    Kind      VARCHAR(16)   NOT NULL,
    OwnerId   INT           NOT NULL,
    Community VARCHAR(40)   NOT NULL CONSTRAINT DF_Items_Community DEFAULT '',
    Ref       VARCHAR(40)   NOT NULL CONSTRAINT DF_Items_Ref DEFAULT '',
    Status    VARCHAR(12)   NOT NULL CONSTRAINT DF_Items_Status DEFAULT '',
    Data      NVARCHAR(MAX) NOT NULL,
    Views     INT           NOT NULL CONSTRAINT DF_Items_Views DEFAULT 0,
    Clicks    INT           NOT NULL CONSTRAINT DF_Items_Clicks DEFAULT 0,
    EndsAt    DATETIME2     NULL,
    CreatedAt DATETIME2     NOT NULL CONSTRAINT DF_Items_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2     NOT NULL CONSTRAINT DF_Items_UpdatedAt DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_Items_Kind ON dbo.Items (Kind, Id DESC);
  CREATE INDEX IX_Items_Owner ON dbo.Items (OwnerId, Kind);
  CREATE INDEX IX_Items_Ref ON dbo.Items (Ref, Kind);
END;
IF OBJECT_ID(N'dbo.ItemLinks', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.ItemLinks (
    ItemId    INT         NOT NULL CONSTRAINT FK_ItemLinks_Items REFERENCES dbo.Items (Id) ON DELETE CASCADE,
    UserId    INT         NOT NULL,
    Kind      VARCHAR(12) NOT NULL,
    CreatedAt DATETIME2   NOT NULL CONSTRAINT DF_ItemLinks_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ItemLinks PRIMARY KEY (ItemId, UserId, Kind)
  );
  CREATE INDEX IX_ItemLinks_User ON dbo.ItemLinks (UserId, Kind);
END;
IF OBJECT_ID(N'dbo.Follows', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Follows (
    UserId    INT       NOT NULL,
    TargetId  INT       NOT NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Follows_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Follows PRIMARY KEY (UserId, TargetId)
  );
  CREATE INDEX IX_Follows_Target ON dbo.Follows (TargetId);
END;
IF OBJECT_ID(N'dbo.Blocks', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Blocks (
    UserId    INT       NOT NULL,
    TargetId  INT       NOT NULL,
    CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Blocks_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Blocks PRIMARY KEY (UserId, TargetId)
  );
END;
IF OBJECT_ID(N'dbo.Messages', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Messages (
    Id        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Messages PRIMARY KEY,
    Conv      VARCHAR(40)    NOT NULL,
    UserId    INT            NOT NULL,
    Body      NVARCHAR(2000) NOT NULL,
    FileKey   VARCHAR(100)   NOT NULL CONSTRAINT DF_Messages_FileKey DEFAULT '',
    FileName  NVARCHAR(80)   NOT NULL CONSTRAINT DF_Messages_FileName DEFAULT N'',
    CreatedAt DATETIME2      NOT NULL CONSTRAINT DF_Messages_CreatedAt DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_Messages_Conv ON dbo.Messages (Conv, Id);
  CREATE INDEX IX_Messages_User ON dbo.Messages (UserId);
END;
IF OBJECT_ID(N'dbo.ConvReads', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.ConvReads (
    UserId    INT         NOT NULL,
    Conv      VARCHAR(40) NOT NULL,
    LastId    BIGINT      NOT NULL CONSTRAINT DF_ConvReads_LastId DEFAULT 0,
    Muted     BIT         NOT NULL CONSTRAINT DF_ConvReads_Muted DEFAULT 0,
    TouchedAt DATETIME2   NOT NULL CONSTRAINT DF_ConvReads_TouchedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ConvReads PRIMARY KEY (UserId, Conv)
  );
END;
IF OBJECT_ID(N'dbo.Notices', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Notices (
    Id        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notices PRIMARY KEY,
    UserId    INT           NOT NULL,
    Kind      VARCHAR(12)   NOT NULL,
    Text      NVARCHAR(400) NOT NULL,
    Link      VARCHAR(120)  NOT NULL,
    WhoId     INT           NOT NULL CONSTRAINT DF_Notices_WhoId DEFAULT 0,
    Community VARCHAR(40)   NOT NULL CONSTRAINT DF_Notices_Community DEFAULT '',
    CreatedAt DATETIME2     NOT NULL CONSTRAINT DF_Notices_CreatedAt DEFAULT SYSUTCDATETIME(),
    ReadAt    DATETIME2     NULL
  );
  CREATE INDEX IX_Notices_User ON dbo.Notices (UserId, Id DESC);
  CREATE INDEX IX_Notices_CreatedAt ON dbo.Notices (CreatedAt);
END;
IF OBJECT_ID(N'dbo.EventStaff', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.EventStaff (
    EventId   VARCHAR(24) NOT NULL,
    UserId    INT         NOT NULL CONSTRAINT FK_EventStaff_Users REFERENCES dbo.Users (Id) ON DELETE CASCADE,
    Role      VARCHAR(8)  NOT NULL,
    CreatedAt DATETIME2   NOT NULL CONSTRAINT DF_EventStaff_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_EventStaff PRIMARY KEY (EventId, UserId)
  );
  CREATE INDEX IX_EventStaff_User ON dbo.EventStaff (UserId);
END;
IF OBJECT_ID(N'dbo.Prefs', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Prefs (
    UserId INT           NOT NULL CONSTRAINT PK_Prefs PRIMARY KEY,
    Bio    NVARCHAR(160) NOT NULL CONSTRAINT DF_Prefs_Bio DEFAULT N'',
    Photo  VARCHAR(100)  NOT NULL CONSTRAINT DF_Prefs_Photo DEFAULT '',
    Cover  VARCHAR(100)  NOT NULL CONSTRAINT DF_Prefs_Cover DEFAULT '',
    Vis    VARCHAR(12)   NOT NULL CONSTRAINT DF_Prefs_Vis DEFAULT 'staff',
    Data   NVARCHAR(MAX) NOT NULL CONSTRAINT DF_Prefs_Data DEFAULT N''
  );
END;";

    public static void Ensure()
    {
        if (ready) return;
        lock (Gate)
        {
            if (ready) return;
            using (SqlConnection conn = Db.Open())
            {
                using (SqlCommand cmd = new SqlCommand(Sql, conn)) cmd.ExecuteNonQuery();
                using (SqlCommand cmd = new SqlCommand(Sql2, conn)) cmd.ExecuteNonQuery();
            }
            ready = true;
        }
    }
}
