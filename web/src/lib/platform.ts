import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { FEED_POST_BODY_MAX } from "@/lib/feed-limits";

let connection: Database.Database | undefined;

function ensureFeedPostBodyMax(database: Database.Database) {
  const table = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'feed_posts'").get() as { sql: string } | undefined;
  if (!table?.sql || table.sql.includes(`BETWEEN 1 AND ${FEED_POST_BODY_MAX}`)) return;
  const present = new Set((database.pragma("table_info(feed_posts)") as { name: string }[]).map((column) => column.name));
  const copy = [
    "id", "user_id", "body", "created_at", "author_label", "base_views",
    "schedule_id", "pinned_at", "staff_pinned_at", "staff_pinned_by", "staff_pinned_until",
  ].filter((name) => present.has(name));
  database.pragma("foreign_keys = OFF");
  try {
    database.transaction(() => {
      database.exec("DROP TRIGGER IF EXISTS post_public_ids_insert");
      database.exec("DROP TABLE IF EXISTS feed_posts_new");
      database.exec(`CREATE TABLE feed_posts_new (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND ${FEED_POST_BODY_MAX}),
        schedule_id TEXT,
        author_label TEXT,
        base_views INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        pinned_at TEXT,
        staff_pinned_at TEXT,
        staff_pinned_by TEXT,
        staff_pinned_until TEXT
      )`);
      database.exec(`INSERT INTO feed_posts_new (${copy.join(", ")}) SELECT ${copy.join(", ")} FROM feed_posts`);
      database.exec("DROP TABLE feed_posts");
      database.exec("ALTER TABLE feed_posts_new RENAME TO feed_posts");
      database.exec("CREATE INDEX IF NOT EXISTS feed_posts_recent ON feed_posts(created_at DESC)");
      database.exec("CREATE INDEX IF NOT EXISTS feed_posts_author_pinned ON feed_posts(user_id, pinned_at DESC, created_at DESC)");
      database.exec("CREATE INDEX IF NOT EXISTS feed_posts_staff_pinned ON feed_posts(staff_pinned_until DESC, staff_pinned_at DESC, created_at DESC)");
      database.exec("CREATE UNIQUE INDEX IF NOT EXISTS feed_posts_schedule ON feed_posts(schedule_id) WHERE schedule_id IS NOT NULL");
      database.exec(`CREATE TRIGGER IF NOT EXISTS post_public_ids_insert AFTER INSERT ON feed_posts
        BEGIN INSERT INTO post_public_ids (post_id) VALUES (NEW.id); END`);
    })();
  } finally {
    database.pragma("foreign_keys = ON");
  }
}

export function db() {
  if (connection) return connection;
  const filename = process.env.RUTA_DB_PATH ?? path.join(process.cwd(), "data", "ruta.sqlite");
  mkdirSync(path.dirname(filename), { recursive: true });
  const database = new Database(filename);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS registration_codes (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      verified_token_hash TEXT,
      verified_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      teacher_key TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      body TEXT NOT NULL CHECK (length(body) BETWEEN 20 AND 1000),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (teacher_key, user_id)
    );
    CREATE INDEX IF NOT EXISTS reviews_teacher ON reviews(teacher_key, created_at DESC);
    CREATE TABLE IF NOT EXISTS saved_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      career TEXT NOT NULL,
      period TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS plans_user ON saved_plans(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS direct_messages (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
      item_id TEXT REFERENCES marketplace_items(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS direct_messages_sender ON direct_messages(sender_id, recipient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS direct_messages_recipient ON direct_messages(recipient_id, sender_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS direct_messages_unread ON direct_messages(recipient_id, read_at, created_at DESC);
    CREATE TABLE IF NOT EXISTS media_attachments (
      id TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('post', 'comment', 'message')),
      owner_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS media_attachments_owner ON media_attachments(owner_type, owner_id, position);
    CREATE TABLE IF NOT EXISTS media_usage (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      used_bytes INTEGER NOT NULL DEFAULT 0 CHECK (used_bytes >= 0)
    );
    CREATE TABLE IF NOT EXISTS feed_posts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND ${FEED_POST_BODY_MAX}),
      schedule_id TEXT,
      author_label TEXT,
      base_views INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS feed_posts_recent ON feed_posts(created_at DESC);
    CREATE TABLE IF NOT EXISTS feed_likes (
      post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS feed_views (
      post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS feed_comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES feed_comments(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS feed_comments_post ON feed_comments(post_id, created_at);
    CREATE TABLE IF NOT EXISTS feed_comment_likes (
      comment_id TEXT NOT NULL REFERENCES feed_comments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (comment_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS feed_mentions (
      post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS feed_reports (
      post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS marketplace_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      campus TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS marketplace_items_recent ON marketplace_items(created_at DESC);
    CREATE TABLE IF NOT EXISTS marketplace_photos (
      item_id TEXT NOT NULL REFERENCES marketplace_items(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (item_id, position)
    );
    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL CHECK (length(subject) BETWEEN 4 AND 100),
      body TEXT NOT NULL CHECK (length(body) BETWEEN 10 AND 2000),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ticket_number INTEGER
    );
    CREATE INDEX IF NOT EXISTS support_tickets_user ON support_tickets(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket ON support_ticket_messages(ticket_id, created_at);
    CREATE TABLE IF NOT EXISTS support_ticket_reads (
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_message_id TEXT,
      PRIMARY KEY (ticket_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS discord_levels (
      discord_id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0,
      last_awarded_at INTEGER NOT NULL DEFAULT 0, counting_numbers INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS discord_links (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      discord_id TEXT NOT NULL UNIQUE, discord_username TEXT NOT NULL,
      linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS xp_awards (
      event_key TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      xp INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS xp_awards_user ON xp_awards(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS friendships (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      responded_at TEXT,
      CHECK (requester_id != addressee_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_unique ON friendships(requester_id, addressee_id);
    CREATE INDEX IF NOT EXISTS friendships_addressee_status ON friendships(addressee_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS friendships_requester_status ON friendships(requester_id, status, created_at DESC);
    CREATE TABLE IF NOT EXISTS wall_posts (
      id TEXT PRIMARY KEY,
      wall_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 1000),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS wall_posts_wall_recent ON wall_posts(wall_user_id, created_at DESC);
  `);
  const postColumns = new Set((database.pragma("table_info(feed_posts)") as { name: string }[]).map((column) => column.name));
  if (!(database.pragma("table_info(marketplace_photos)") as { name: string }[]).some(column => column.name === "size"))
    database.exec("ALTER TABLE marketplace_photos ADD COLUMN size INTEGER NOT NULL DEFAULT 0");
  if (!postColumns.has("author_label")) database.exec("ALTER TABLE feed_posts ADD COLUMN author_label TEXT");
  if (!postColumns.has("base_views")) database.exec("ALTER TABLE feed_posts ADD COLUMN base_views INTEGER NOT NULL DEFAULT 0");
  if (!(database.pragma("table_info(feed_likes)") as { name: string }[]).some((column) => column.name === "created_at")) database.exec("ALTER TABLE feed_likes ADD COLUMN created_at TEXT");
  if (!(database.pragma("table_info(reviews)") as { name: string }[]).some((column) => column.name === "tags")) database.exec("ALTER TABLE reviews ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'");
  if (!(database.pragma("table_info(users)") as { name: string }[]).some((column) => column.name === "campus")) {
    database.exec("ALTER TABLE users ADD COLUMN campus TEXT");
  }
  const userColumns = new Set((database.pragma("table_info(users)") as { name: string }[]).map((column) => column.name));
  for (const [column, definition] of Object.entries({
    username: "TEXT", first_name: "TEXT", last_name: "TEXT", favorite_color: "TEXT",
    bio: "TEXT", birth_date: "TEXT", avatar_data: "BLOB", avatar_mime: "TEXT",
    banner_data: "BLOB", banner_mime: "TEXT", role: "TEXT NOT NULL DEFAULT 'user'",
    faculty: "TEXT", career: "TEXT", last_active_at: "TEXT",
    show_campus: "INTEGER NOT NULL DEFAULT 1", show_faculty: "INTEGER NOT NULL DEFAULT 1",
    show_career: "INTEGER NOT NULL DEFAULT 1", allow_post_likes: "INTEGER NOT NULL DEFAULT 1",
    allow_post_comments: "INTEGER NOT NULL DEFAULT 1",
    website: "TEXT", username_changed_at: "TEXT",
  })) {
    if (!userColumns.has(column)) database.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
  }
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(username) WHERE username IS NOT NULL");
  const feedColumns = new Set((database.prepare("PRAGMA table_info(feed_posts)").all() as { name: string }[]).map(column => column.name));
  if (!feedColumns.has("schedule_id")) database.exec("ALTER TABLE feed_posts ADD COLUMN schedule_id TEXT");
  if (!feedColumns.has("pinned_at")) database.exec("ALTER TABLE feed_posts ADD COLUMN pinned_at TEXT");
  if (!feedColumns.has("staff_pinned_at")) database.exec("ALTER TABLE feed_posts ADD COLUMN staff_pinned_at TEXT");
  if (!feedColumns.has("staff_pinned_by")) database.exec("ALTER TABLE feed_posts ADD COLUMN staff_pinned_by TEXT");
  if (!feedColumns.has("staff_pinned_until")) database.exec("ALTER TABLE feed_posts ADD COLUMN staff_pinned_until TEXT");
  const commentColumns = new Set((database.prepare("PRAGMA table_info(feed_comments)").all() as { name: string }[]).map(column => column.name));
  if (!commentColumns.has("parent_id")) database.exec("ALTER TABLE feed_comments ADD COLUMN parent_id TEXT REFERENCES feed_comments(id) ON DELETE CASCADE");
  database.exec("CREATE INDEX IF NOT EXISTS feed_comments_parent ON feed_comments(parent_id, created_at)");
  database.exec("CREATE INDEX IF NOT EXISTS feed_posts_author_pinned ON feed_posts(user_id, pinned_at DESC, created_at DESC)");
  database.exec("CREATE INDEX IF NOT EXISTS feed_posts_staff_pinned ON feed_posts(staff_pinned_until DESC, staff_pinned_at DESC, created_at DESC)");
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS feed_posts_schedule ON feed_posts(schedule_id) WHERE schedule_id IS NOT NULL");
  if (!(database.pragma("table_info(direct_messages)") as { name: string }[]).some((column) => column.name === "read_at")) {
    database.exec("ALTER TABLE direct_messages ADD COLUMN read_at TEXT");
  }
  database.exec("CREATE INDEX IF NOT EXISTS direct_messages_unread ON direct_messages(recipient_id, read_at, created_at DESC)");
  const ticketColumns = new Set((database.pragma("table_info(support_tickets)") as { name: string }[]).map((column) => column.name));
  if (!ticketColumns.has("ticket_number")) database.exec("ALTER TABLE support_tickets ADD COLUMN ticket_number INTEGER");
  database.exec(`UPDATE support_tickets
    SET ticket_number = (
      SELECT COUNT(*) FROM support_tickets AS earlier
      WHERE earlier.created_at < support_tickets.created_at
         OR (earlier.created_at = support_tickets.created_at AND earlier.id <= support_tickets.id)
    )
    WHERE ticket_number IS NULL`);
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_number ON support_tickets(ticket_number)");
  database.exec(`CREATE TABLE IF NOT EXISTS support_ticket_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec("CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket ON support_ticket_messages(ticket_id, created_at)");
  database.exec(`CREATE TABLE IF NOT EXISTS support_ticket_reads (
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_message_id TEXT,
    PRIMARY KEY (ticket_id, user_id)
  )`);
  database.exec(`INSERT INTO support_ticket_messages (id, ticket_id, sender_id, body, created_at)
    SELECT support_tickets.id || ':opener', support_tickets.id, support_tickets.user_id, support_tickets.body, support_tickets.created_at
    FROM support_tickets
    WHERE NOT EXISTS (
      SELECT 1 FROM support_ticket_messages WHERE support_ticket_messages.ticket_id = support_tickets.id
    )`);
  database.exec(`CREATE TABLE IF NOT EXISTS feed_poll_options (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
    position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 3)
  )`);
  database.exec("CREATE INDEX IF NOT EXISTS feed_poll_options_post ON feed_poll_options(post_id, position)");
  database.exec(`CREATE TABLE IF NOT EXISTS feed_poll_votes (
    post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option_id TEXT NOT NULL REFERENCES feed_poll_options(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (post_id, user_id)
  )`);
  database.exec("CREATE INDEX IF NOT EXISTS feed_poll_votes_option ON feed_poll_votes(option_id)");
  database.exec(`CREATE TABLE IF NOT EXISTS post_public_ids (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id TEXT NOT NULL UNIQUE REFERENCES feed_posts(id) ON DELETE CASCADE
  )`);
  database.exec("INSERT OR IGNORE INTO post_public_ids (post_id) SELECT id FROM feed_posts ORDER BY created_at, rowid");
  database.exec(`CREATE TRIGGER IF NOT EXISTS post_public_ids_insert AFTER INSERT ON feed_posts
    BEGIN INSERT INTO post_public_ids (post_id) VALUES (NEW.id); END`);
  database.exec(`CREATE TABLE IF NOT EXISTS admin_totp (
    id TEXT PRIMARY KEY CHECK (id = 'primary'),
    secret TEXT NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS admin_login_attempts (
    id TEXT PRIMARY KEY,
    ip TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  database.exec("CREATE INDEX IF NOT EXISTS admin_login_attempts_ip ON admin_login_attempts(ip, created_at)");
  database.exec(`CREATE TABLE IF NOT EXISTS admin_restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    campus TEXT NOT NULL,
    area TEXT NOT NULL DEFAULT '',
    hours TEXT NOT NULL DEFAULT '',
    cuisine TEXT NOT NULL DEFAULT 'Restaurante',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    photo TEXT NOT NULL DEFAULT '',
    logo TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS admin_hidden_places (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS admin_place_files (
    place_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('photo', 'logo')),
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (place_id, kind)
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS professor_reports (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    campus TEXT NOT NULL,
    faculty TEXT NOT NULL,
    courses TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'added', 'rejected')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  database.exec("CREATE INDEX IF NOT EXISTS professor_reports_user ON professor_reports(user_id, created_at DESC)");
  database.exec("CREATE INDEX IF NOT EXISTS professor_reports_status ON professor_reports(status, created_at DESC)");
  ensureFeedPostBodyMax(database);
  connection = database;
  return database;
}


export function batch(rows: [string, ...unknown[]][]) {
  db().transaction(() => {
    for (const [sql, ...args] of rows) db().prepare(sql).run(...args);
  })();
}

export async function storeMedia(data: Buffer | null) { return data; }
export async function deleteMedia(_data: Buffer | string | null) {}
export async function readMedia(data: Buffer) { return new Uint8Array(data); }
export async function readMediaRange(data: Buffer, start: number, end: number) { return new Uint8Array(data.subarray(start, end + 1)); }
export async function checkMediaStore() { db().prepare("SELECT 1 FROM media_attachments LIMIT 1").get(); }
export async function deliverCode(email: string, code: string) {
  if (process.env.NODE_ENV !== "development") throw new Error("Email service unavailable");
  return { devCode: code };
}

export async function canSendCode(_request: Request, _email: string) { return true; }
export async function canAttemptLogin(_request: Request, _email: string) { return true; }

export function discordSecrets() {
  const secret = process.env.DISCORD_CLIENT_SECRET ?? "";
  return { clientSecret: secret === "PENDING_DISCORD_CLIENT_SECRET" ? "" : secret, levelsSecret: process.env.CIMA_HEARTBEAT_SECRET ?? "" };
}
