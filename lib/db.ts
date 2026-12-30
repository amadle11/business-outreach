import { createClient, type Client, type InValue } from "@libsql/client";

let client: Client | null = null;
let ready: Promise<void> | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL,
  summary TEXT,
  found INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id TEXT UNIQUE,
  batch_id INTEGER,
  is_sample INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  category TEXT,
  primary_type TEXT,
  types TEXT,
  profile TEXT,
  address TEXT,
  street TEXT,
  city TEXT,
  state TEXT,
  zip TEXT,
  phone TEXT,
  email TEXT,
  socials TEXT,
  listed_website TEXT,
  hours TEXT,
  rating REAL,
  review_count INTEGER,
  reviews TEXT,
  photos TEXT,
  maps_url TEXT,
  lat REAL,
  lng REAL,
  business_status TEXT,
  search_query TEXT,
  slug TEXT UNIQUE NOT NULL,
  token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  channel TEXT,
  notes TEXT,
  deal_value REAL,
  follow_up_at TEXT,
  followups_sent INTEGER NOT NULL DEFAULT 0,
  contacted_at TEXT,
  email_message_id TEXT,
  needs_response INTEGER NOT NULL DEFAULT 0,
  last_reply_at TEXT,
  last_reply_snippet TEXT,
  scans INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_status ON businesses(status);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER,
  type TEXT NOT NULL,
  detail TEXT,
  meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_biz ON events(business_id);
CREATE TABLE IF NOT EXISTS suppression (
  value TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function getClient(): Client {
  if (!client) {
    client = createClient({
      url: process.env.DATABASE_URL || "file:local.db",
      authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
    });
  }
  return client;
}

// Columns added after the first release. SQLite has no "ADD COLUMN IF NOT EXISTS", so failures are ignored.
const MIGRATIONS = [
  // Dec 22: addresses saved with "mailto." or "mailto:" in front (they bounce). Safe to run every start.
  "UPDATE businesses SET email=lower(substr(email, 8)), updated_at=datetime('now') WHERE lower(email) LIKE 'mailto.%' OR lower(email) LIKE 'mailto:%'",
  "ALTER TABLE businesses ADD COLUMN lead_type TEXT NOT NULL DEFAULT 'no_site'",
  "ALTER TABLE businesses ADD COLUMN site_score INTEGER",
  "ALTER TABLE businesses ADD COLUMN site_issues TEXT",
  "ALTER TABLE businesses ADD COLUMN site_checked_at TEXT",
  "ALTER TABLE businesses ADD COLUMN custom_html TEXT",
  "ALTER TABLE businesses ADD COLUMN custom_built_at TEXT",
  "ALTER TABLE businesses ADD COLUMN build_error TEXT",
  "ALTER TABLE businesses ADD COLUMN build_attempts INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE businesses ADD COLUMN build_notes TEXT",
  "ALTER TABLE businesses ADD COLUMN qa_status TEXT",
  "ALTER TABLE businesses ADD COLUMN qa_notes TEXT",
  "ALTER TABLE businesses ADD COLUMN qa_at TEXT",
  "ALTER TABLE businesses ADD COLUMN ok_to_send INTEGER NOT NULL DEFAULT 0",
  // The email finder's last look: when, and in plain words why no address was found (or where it was).
  "ALTER TABLE businesses ADD COLUMN email_note TEXT",
  "ALTER TABLE businesses ADD COLUMN email_checked_at TEXT",
  // Dec 22 reset: every sample has its own design brief, a score, and a "print" to compare it with the others.
  "ALTER TABLE businesses ADD COLUMN design_brief TEXT",
  "ALTER TABLE businesses ADD COLUMN design_print TEXT",
  "ALTER TABLE businesses ADD COLUMN qa_score INTEGER",
  // You looked at an address the check wasn't sure about and said it's right.
  "ALTER TABLE businesses ADD COLUMN email_confirmed INTEGER NOT NULL DEFAULT 0",
  // Dec 24: "Redesign". The note stays on the lead until a rebuild that follows it passes the check.
  "ALTER TABLE businesses ADD COLUMN redesign_note TEXT",
  `CREATE TABLE IF NOT EXISTS redesigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    done_at TEXT,
    changed TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS shots (
    business_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (business_id, kind)
  )`,
  // Dec 27: three tracks, services per business, review replies, and no calling. Every lead so far is a website lead.
  "ALTER TABLE businesses ADD COLUMN tracks TEXT NOT NULL DEFAULT 'sites'",
  "ALTER TABLE businesses ADD COLUMN offer TEXT",
  `CREATE TABLE IF NOT EXISTS review_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    author TEXT NOT NULL,
    rating INTEGER NOT NULL,
    said TEXT NOT NULL,
    draft TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT,
    UNIQUE (business_id, key)
  )`,
  "UPDATE businesses SET status='new' WHERE status='to_call'",
  // Dec 28: a fine website plus an email is a Systems and Automations lead now, so the ones set aside earlier come back.
  `UPDATE businesses SET status='new', lead_type='has_site',
     tracks=CASE WHEN category LIKE '%account%' OR category LIKE '%property%' OR category LIKE '%medical%' OR category LIKE '%dental%' OR category LIKE '%dentist%'
       OR category LIKE '%clinic%' OR category LIKE '%insurance%' OR category LIKE '%law%' OR category LIKE '%staffing%' THEN 'automations,systems' ELSE 'systems,automations' END
   WHERE status='modern_site' AND is_sample=0 AND email IS NOT NULL AND listed_website IS NOT NULL`,
  // Dec 29: one row per email that left for a business, by New York day. lib/limit.ts counts them.
  "CREATE TABLE IF NOT EXISTS sends (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  "CREATE INDEX IF NOT EXISTS idx_sends_day ON sends(day)",
  // Dec 29: is their own website good or bad? 'bad' includes having none. Empty when the app can't tell.
  "ALTER TABLE businesses ADD COLUMN site_call TEXT",
  // The calls the earlier website checks already made. A check that was blocked or skipped made none, and neither did a
  // score of 0 with no record of the check, because both look the same afterwards.
  `UPDATE businesses SET site_call=CASE
     WHEN lead_type IN ('no_site','outdated') THEN 'bad'
     ELSE coalesce(
       (SELECT CASE WHEN json_extract(e.meta,'$.skipped') IS NOT NULL THEN NULL
                    WHEN json_extract(e.meta,'$.major')=1 AND json_extract(e.meta,'$.score')>=coalesce((SELECT CAST(value AS INTEGER) FROM settings WHERE key='min_outdated_score'),35) THEN 'bad'
                    ELSE 'good' END
          FROM events e WHERE e.business_id=businesses.id AND e.type='found' AND json_type(e.meta)='object' AND e.created_at>=businesses.site_checked_at ORDER BY e.id DESC LIMIT 1),
       CASE WHEN site_score>0 AND site_score<coalesce((SELECT CAST(value AS INTEGER) FROM settings WHERE key='min_outdated_score'),35) THEN 'good' END)
     END
   WHERE site_call IS NULL AND is_sample=0 AND site_checked_at IS NOT NULL AND status NOT IN ('modern_site','checking')`,
];

/**
 * The hosting plan allows about 50 database calls per request, so a start that has nothing to add makes just one.
 * The list's own length is the version: adding a line above is enough to have it run once. Only the new lines run, so
 * a line that moved leads on one day never moves others later.
 */
const VERSION = `s${MIGRATIONS.length}`;
export async function migrate(c: Client) {
  const now = await c.execute("SELECT value FROM settings WHERE key='schema_version'").catch(() => null);
  if (now?.rows[0]?.value === VERSION) return;
  await c.executeMultiple(SCHEMA);
  const have = new Set((await c.execute("PRAGMA table_info(businesses)")).rows.map((r) => String(r.name)));
  const done = Number(String(now?.rows[0]?.value ?? "").match(/^s(\d+)$/)?.[1] ?? 0);
  for (const m of MIGRATIONS.slice(done < MIGRATIONS.length ? done : 0)) {
    const col = m.match(/ADD COLUMN (\w+)/)?.[1];
    if (col && have.has(col)) continue;
    await c.execute(m).catch((e) => {
      // Another copy of the app may have added it a moment ago.
      if (!/duplicate column/i.test(String(e))) throw e;
    });
  }
  await c.execute({ sql: "INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [VERSION] });
}

export async function db(): Promise<Client> {
  const c = getClient();
  if (!ready) {
    ready = migrate(c).catch((e) => {
      ready = null;
      throw e;
    });
  }
  await ready;
  return c;
}

/**
 * The database is reached over the internet, and one dropped call used to take the whole page down with it.
 * Reading twice is always safe, so a read that failed on the way there gets two more tries. Writes never do.
 */
const DROPPED = /network connection lost|fetch failed|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|terminated|timed? ?out|HTTP status (?:429|50[0234])|status code 50[0234]/i;
export async function again<T>(sql: string, go: () => Promise<T>, wait = 150): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await go();
    } catch (e) {
      const said = `${(e as Error)?.message} ${((e as Error)?.cause as Error)?.message ?? ""}`;
      if (i >= 2 || !/^\s*(?:select|with|pragma)\b/i.test(sql) || !DROPPED.test(said)) throw e;
      await new Promise((r) => setTimeout(r, wait * (i + 1)));
    }
  }
}

export type Row = Record<string, unknown>;

export async function all<T = Row>(sql: string, args: InValue[] = []): Promise<T[]> {
  const c = await db();
  const r = await again(sql, () => c.execute({ sql, args }));
  return r.rows.map((row) => ({ ...row }) as T);
}

export async function one<T = Row>(sql: string, args: InValue[] = []): Promise<T | null> {
  const rows = await all<T>(sql, args);
  return rows[0] ?? null;
}

export async function run(sql: string, args: InValue[] = []) {
  const c = await db();
  return c.execute({ sql, args });
}

/** Several writes in one call: all of them happen or none do. */
export async function batch(stmts: { sql: string; args?: InValue[] }[]) {
  if (!stmts.length) return;
  const c = await db();
  await c.batch(stmts.map((s) => ({ sql: s.sql, args: s.args ?? [] })), "write");
}
export const eventStmt = (businessId: number | null, type: string, detail: string) => ({
  sql: "INSERT INTO events (business_id, type, detail) VALUES (?, ?, ?)",
  args: [businessId, type, detail] as InValue[],
});

export function nowIso() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

export async function logEvent(
  businessId: number | null,
  type: string,
  detail?: string,
  meta?: unknown,
) {
  await run("INSERT INTO events (business_id, type, detail, meta) VALUES (?, ?, ?, ?)", [
    businessId,
    type,
    detail ?? null,
    meta === undefined ? null : JSON.stringify(meta),
  ]);
}
