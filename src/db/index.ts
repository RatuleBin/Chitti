import path from "node:path";
import fs from "node:fs";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

const databaseUrl = (process.env.DATABASE_URL || "").trim();

const globalForDb = globalThis as typeof globalThis & {
  __chittiPool?: Pool;
  __chittiPglite?: PGlite;
  __chittiDrizzle?: ReturnType<typeof drizzlePg<typeof schema>>;
  __chittiSchemaReady?: Promise<void>;
  __chittiSchemaHash?: number;
  __chittiShutdownHooked?: boolean;
};

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  id integer PRIMARY KEY,
  assistant_name text NOT NULL DEFAULT 'Chitti',
  owner_name text NOT NULL DEFAULT '',
  owner_phone text NOT NULL DEFAULT '',
  company_name text NOT NULL DEFAULT 'My Team',
  context text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'Asia/Dhaka',
  workdays text NOT NULL DEFAULT '0,1,2,3,4',
  checkin_time text NOT NULL DEFAULT '10:00',
  reminder_time text NOT NULL DEFAULT '13:00',
  summary_time text NOT NULL DEFAULT '19:00',
  checkin_enabled boolean NOT NULL DEFAULT false,
  reminder_enabled boolean NOT NULL DEFAULT false,
  summary_enabled boolean NOT NULL DEFAULT true,
  summary_everyday boolean NOT NULL DEFAULT true,
  checkin_message text NOT NULL DEFAULT '',
  manager_style text NOT NULL DEFAULT 'balanced',
  allow_coordination boolean NOT NULL DEFAULT false,
  inbox_mode text NOT NULL DEFAULT 'smart',
  alert_urgent boolean NOT NULL DEFAULT true,
  model text NOT NULL DEFAULT 'deepseek/deepseek-chat',
  temperature real NOT NULL DEFAULT 0.3,
  whatsapp_mode text NOT NULL DEFAULT 'dedicated',
  auto_introduce boolean NOT NULL DEFAULT false,
  chitti_number text NOT NULL DEFAULT '',
  chitti_profile_name text NOT NULL DEFAULT '',
  wa_state text NOT NULL DEFAULT '',
  wa_checked_at timestamptz,
  welcomed_at timestamptz,
  gmail_email text NOT NULL DEFAULT '',
  gmail_app_password text NOT NULL DEFAULT '',
  gmail_auto_sync boolean NOT NULL DEFAULT false,
  gmail_last_synced_at timestamptz,
  super_brain_mode boolean NOT NULL DEFAULT true,
  ai_api_key text NOT NULL DEFAULT '',
  evolution_url text NOT NULL DEFAULT '',
  evolution_api_key text NOT NULL DEFAULT '',
  evolution_instance text NOT NULL DEFAULT 'chitti',
  admin_password text NOT NULL DEFAULT '64325319',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS members (
  id serial PRIMARY KEY,
  name text NOT NULL,
  phone text NOT NULL,
  role text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT 'General',
  experience_years integer NOT NULL DEFAULT 15,
  ai_specialty text NOT NULL DEFAULT '',
  seniority_tier text NOT NULL DEFAULT 'Distinguished Principal',
  ai_stack text NOT NULL DEFAULT '',
  key_strengths text NOT NULL DEFAULT '',
  responsibilities text NOT NULL DEFAULT '',
  is_ai boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  leave_until text,
  leave_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  introduced_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS members_phone_idx ON members (phone);

CREATE TABLE IF NOT EXISTS clients (
  id serial PRIMARY KEY,
  name text NOT NULL,
  company text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  project text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active',
  retainer_amount text NOT NULL DEFAULT '',
  invoice_amount text NOT NULL DEFAULT '',
  invoice_status text NOT NULL DEFAULT 'none',
  invoice_due_date text,
  next_milestone text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  auto_reply boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  last_contact_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clients_phone_idx ON clients (phone);
CREATE INDEX IF NOT EXISTS clients_status_idx ON clients (status);

CREATE TABLE IF NOT EXISTS threads (
  id serial PRIMARY KEY,
  jid text NOT NULL,
  phone text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'contact',
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  client_id integer REFERENCES clients(id) ON DELETE SET NULL,
  unread integer NOT NULL DEFAULT 0,
  needs_attention boolean NOT NULL DEFAULT false,
  category text,
  urgency text,
  summary text,
  suggested_reply text,
  last_auto_reply_at timestamptz,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_preview text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS threads_jid_idx ON threads (jid);
CREATE INDEX IF NOT EXISTS threads_last_idx ON threads (last_message_at);

CREATE TABLE IF NOT EXISTS messages (
  id serial PRIMARY KEY,
  thread_id integer NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  direction text NOT NULL,
  kind text NOT NULL DEFAULT 'chat',
  content text NOT NULL,
  external_id text,
  delivery text,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_thread_idx ON messages (thread_id);
CREATE UNIQUE INDEX IF NOT EXISTS messages_external_idx ON messages (external_id);

CREATE TABLE IF NOT EXISTS checkins (
  id serial PRIMARY KEY,
  member_id integer NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date text NOT NULL,
  sent_at timestamptz,
  reminded_at timestamptz,
  responded_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
);
CREATE UNIQUE INDEX IF NOT EXISTS checkins_member_date_idx ON checkins (member_id, date);

CREATE TABLE IF NOT EXISTS updates (
  id serial PRIMARY KEY,
  member_id integer NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date text NOT NULL,
  completed text NOT NULL DEFAULT 'None',
  in_progress text NOT NULL DEFAULT 'None',
  blockers text NOT NULL DEFAULT 'None',
  status text NOT NULL DEFAULT 'In Progress',
  quality integer,
  assessment text,
  raw_message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS updates_member_date_idx ON updates (member_id, date);
CREATE INDEX IF NOT EXISTS updates_date_idx ON updates (date);

CREATE TABLE IF NOT EXISTS tasks (
  id serial PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  assignee_id integer REFERENCES members(id) ON DELETE SET NULL,
  client_id integer REFERENCES clients(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'todo',
  priority text NOT NULL DEFAULT 'medium',
  due_date text,
  created_by text NOT NULL DEFAULT 'owner',
  last_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  completed_date text
);
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (assignee_id);

CREATE TABLE IF NOT EXISTS followups (
  id serial PRIMARY KEY,
  target_type text NOT NULL DEFAULT 'owner',
  member_id integer REFERENCES members(id) ON DELETE CASCADE,
  client_id integer REFERENCES clients(id) ON DELETE CASCADE,
  phone text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  note text NOT NULL,
  due_date text NOT NULL,
  due_time text NOT NULL DEFAULT '10:00',
  status text NOT NULL DEFAULT 'pending',
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS followups_due_idx ON followups (status, due_date);

CREATE TABLE IF NOT EXISTS summaries (
  id serial PRIMARY KEY,
  date text NOT NULL,
  content text NOT NULL,
  stats jsonb NOT NULL,
  delivery text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS summaries_date_idx ON summaries (date);

CREATE TABLE IF NOT EXISTS activity (
  id serial PRIMARY KEY,
  type text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_created_idx ON activity (created_at);

CREATE TABLE IF NOT EXISTS job_runs (
  key text PRIMARY KEY,
  ran_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meetings (
  id serial PRIMARY KEY,
  title text NOT NULL,
  date text NOT NULL,
  raw_notes text NOT NULL,
  summary text NOT NULL,
  decisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  action_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  shared_with_team boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meetings_date_idx ON meetings (date);

CREATE TABLE IF NOT EXISTS memories (
  id serial PRIMARY KEY,
  category text NOT NULL DEFAULT 'rule',
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS memories_created_idx ON memories (created_at);

CREATE TABLE IF NOT EXISTS kudos (
  id serial PRIMARY KEY,
  member_id integer NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  from_name text NOT NULL,
  reason text NOT NULL,
  shared_in_team boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kudos_member_idx ON kudos (member_id);

CREATE TABLE IF NOT EXISTS deploy_targets (
  id serial PRIMARY KEY,
  name text NOT NULL,
  repo_url text NOT NULL DEFAULT '',
  branch text NOT NULL DEFAULT 'main',
  environment text NOT NULL DEFAULT 'production',
  provider text NOT NULL DEFAULT 'webhook',
  deploy_hook_url text NOT NULL DEFAULT '',
  deploy_command text NOT NULL DEFAULT '',
  healthcheck_url text NOT NULL DEFAULT '',
  auto_deploy boolean NOT NULL DEFAULT true,
  auto_rollback boolean NOT NULL DEFAULT true,
  notify_team boolean NOT NULL DEFAULT true,
  webhook_secret text NOT NULL DEFAULT '',
  last_deployed_commit text NOT NULL DEFAULT '',
  last_healthy_commit text NOT NULL DEFAULT '',
  last_status text NOT NULL DEFAULT 'idle',
  last_deployed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deploy_targets_created_idx ON deploy_targets (created_at);

CREATE TABLE IF NOT EXISTS deployments (
  id serial PRIMARY KEY,
  target_id integer NOT NULL REFERENCES deploy_targets(id) ON DELETE CASCADE,
  target_name text NOT NULL,
  environment text NOT NULL DEFAULT 'production',
  branch text NOT NULL DEFAULT 'main',
  commit_sha text NOT NULL DEFAULT '',
  commit_message text NOT NULL DEFAULT '',
  triggered_by text NOT NULL DEFAULT 'manual',
  actor text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued',
  health_ok boolean,
  duration_ms integer,
  summary text NOT NULL DEFAULT '',
  logs text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS deployments_target_idx ON deployments (target_id);
CREATE INDEX IF NOT EXISTS deployments_created_idx ON deployments (created_at);

CREATE TABLE IF NOT EXISTS gmail_products (
  id serial PRIMARY KEY,
  name text NOT NULL,
  vendor text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'software',
  price text NOT NULL DEFAULT '',
  billing_cycle text NOT NULL DEFAULT 'one_time',
  status text NOT NULL DEFAULT 'active',
  order_ref text NOT NULL DEFAULT '',
  renewal_date text,
  purchase_date text,
  source_subject text NOT NULL DEFAULT '',
  source_from text NOT NULL DEFAULT '',
  source_message_id text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gmail_products_created_idx ON gmail_products (created_at);
CREATE INDEX IF NOT EXISTS gmail_products_vendor_idx ON gmail_products (vendor);

ALTER TABLE members ADD COLUMN IF NOT EXISTS leave_until text;
ALTER TABLE members ADD COLUMN IF NOT EXISTS leave_reason text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT 'General';
ALTER TABLE members ADD COLUMN IF NOT EXISTS experience_years integer NOT NULL DEFAULT 15;
ALTER TABLE members ADD COLUMN IF NOT EXISTS ai_specialty text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS seniority_tier text NOT NULL DEFAULT 'Distinguished Principal';
ALTER TABLE members ADD COLUMN IF NOT EXISTS ai_stack text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS key_strengths text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS is_ai boolean NOT NULL DEFAULT true;
UPDATE members SET is_ai = false WHERE phone !~ '^(10000000|8801000000)' AND ai_specialty = '';
ALTER TABLE threads ADD COLUMN IF NOT EXISTS suggested_reply text;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tasks_client_idx ON tasks (client_id);
ALTER TABLE followups ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE CASCADE;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_email text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_app_password text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_auto_sync boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_last_synced_at timestamptz;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS super_brain_mode boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ai_api_key text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_url text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_api_key text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_instance text NOT NULL DEFAULT 'chitti';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS admin_password text NOT NULL DEFAULT '64325319';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS quiet_whatsapp_applied boolean NOT NULL DEFAULT false;
UPDATE settings
SET checkin_enabled = false,
    reminder_enabled = false,
    allow_coordination = false,
    auto_introduce = false,
    quiet_whatsapp_applied = true
WHERE id = 1 AND quiet_whatsapp_applied = false;
UPDATE deploy_targets SET notify_team = false, auto_deploy = false WHERE name = 'Chitti Core';
`;

function registerGracefulShutdown(pglite: PGlite) {
  if (globalForDb.__chittiShutdownHooked) return;
  globalForDb.__chittiShutdownHooked = true;
  const closeCleanly = () => {
    pglite.close().catch(() => {});
  };
  process.once("SIGTERM", closeCleanly);
  process.once("SIGINT", closeCleanly);
  process.once("beforeExit", closeCleanly);
}

async function openPgliteWithRecovery(dataDir: string): Promise<PGlite> {
  if (globalForDb.__chittiPglite) {
    await globalForDb.__chittiPglite.waitReady;
    return globalForDb.__chittiPglite;
  }
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pidFile = path.join(dataDir, "postmaster.pid");
  if (fs.existsSync(pidFile)) {
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore
    }
  }
  try {
    const pg = await PGlite.create(dataDir);
    globalForDb.__chittiPglite = pg;
    registerGracefulShutdown(pg);
    return pg;
  } catch (err) {
    console.warn("[chitti] PGlite recovery needed after unclean shutdown, rebuilding local store:", err);
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    const pg = await PGlite.create(dataDir);
    globalForDb.__chittiPglite = pg;
    registerGracefulShutdown(pg);
    return pg;
  }
}

type DbInstance = ReturnType<typeof drizzlePg<typeof schema>>;

function getOrCreatePoolDb(): { db: DbInstance; init: () => Promise<void> } {
  const pool =
    globalForDb.__chittiPool ??
    new Pool({
      connectionString: databaseUrl,
    });
  if (process.env.NODE_ENV !== "production") {
    globalForDb.__chittiPool = pool;
  }
  const instance = globalForDb.__chittiDrizzle ?? drizzlePg(pool, { schema });
  globalForDb.__chittiDrizzle = instance;
  return {
    db: instance,
    init: async () => {
      await pool.query(BOOTSTRAP_SQL);
    },
  };
}

const isRealPg = Boolean(databaseUrl && !databaseUrl.startsWith("pglite:"));
const poolClient = isRealPg ? getOrCreatePoolDb() : null;

export const db: DbInstance = new Proxy({} as DbInstance, {
  get(_target, prop, receiver) {
    const active = globalForDb.__chittiDrizzle ?? (poolClient ? poolClient.db : undefined);
    if (!active) {
      throw new Error("Database accessed before ensureDb() completed");
    }
    const val = Reflect.get(active, prop, receiver);
    return typeof val === "function" ? val.bind(active) : val;
  },
});

const SCHEMA_HASH = BOOTSTRAP_SQL.length;

export function ensureDb(): Promise<void> {
  if (!globalForDb.__chittiSchemaReady || globalForDb.__chittiSchemaHash !== SCHEMA_HASH) {
    globalForDb.__chittiSchemaHash = SCHEMA_HASH;
    globalForDb.__chittiSchemaReady = (async () => {
      if (poolClient) {
        try {
          await poolClient.init();
          globalForDb.__chittiDrizzle = poolClient.db;
          return;
        } catch (pgErr) {
          console.warn(
            "[chitti] DATABASE_URL PostgreSQL connection failed — falling back cleanly to embedded PGlite store so the server stays up:",
            pgErr instanceof Error ? pgErr.message : pgErr,
          );
        }
      }
      const dataDir = databaseUrl.startsWith("pglite://")
        ? databaseUrl.replace(/^pglite:\/\//, "")
        : path.join(process.cwd(), ".cache", "chitti-pgdata");
      const pg = await openPgliteWithRecovery(dataDir);
      globalForDb.__chittiDrizzle = drizzlePglite(pg, { schema }) as unknown as DbInstance;
      await pg.exec(BOOTSTRAP_SQL);
    })().catch((err) => {
      globalForDb.__chittiSchemaReady = undefined;
      throw err;
    });
  }
  return globalForDb.__chittiSchemaReady;
}
