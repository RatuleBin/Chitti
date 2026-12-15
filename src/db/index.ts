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
  phone2 text NOT NULL DEFAULT '',
  avatar text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT 'General',
  experience_years integer NOT NULL DEFAULT 15,
  key_strengths text NOT NULL DEFAULT '',
  responsibilities text NOT NULL DEFAULT '',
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
  avatar text NOT NULL DEFAULT '',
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
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  date text NOT NULL,
  sent_at timestamptz,
  reminded_at timestamptz,
  responded_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
);
CREATE UNIQUE INDEX IF NOT EXISTS checkins_member_date_idx ON checkins (member_id, date);

CREATE TABLE IF NOT EXISTS updates (
  id serial PRIMARY KEY,
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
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

CREATE TABLE IF NOT EXISTS projects (
  id serial PRIMARY KEY,
  name text NOT NULL,
  client_id integer REFERENCES clients(id) ON DELETE SET NULL,
  lead_id integer REFERENCES members(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active',
  priority text NOT NULL DEFAULT 'medium',
  start_date text,
  due_date text,
  budget text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS projects_client_idx ON projects (client_id);
CREATE INDEX IF NOT EXISTS projects_status_idx ON projects (status);
CREATE INDEX IF NOT EXISTS projects_lead_idx ON projects (lead_id);

CREATE TABLE IF NOT EXISTS milestones (
  id serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  due_date text,
  status text NOT NULL DEFAULT 'open',
  notes text NOT NULL DEFAULT '',
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS milestones_project_idx ON milestones (project_id);
CREATE INDEX IF NOT EXISTS milestones_due_idx ON milestones (status, due_date);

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

CREATE TABLE IF NOT EXISTS task_assignees (
  id serial PRIMARY KEY,
  task_id integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  member_id integer NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, member_id)
);
CREATE INDEX IF NOT EXISTS task_assignees_member_idx ON task_assignees (member_id);

-- Every task's lead is part of its assignee set. Idempotent: rows that exist are left alone,
-- and a task whose lead was removed on purpose has assignee_id NULL, so nothing comes back.
INSERT INTO task_assignees (task_id, member_id)
SELECT t.id, t.assignee_id FROM tasks t
WHERE t.assignee_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM task_assignees x WHERE x.task_id = t.id AND x.member_id = t.assignee_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id serial PRIMARY KEY,
  author_kind text NOT NULL,
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT '',
  content text NOT NULL,
  kind text NOT NULL DEFAULT 'chat',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_created_idx ON chat_messages (created_at);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reply_to_id integer REFERENCES chat_messages(id) ON DELETE SET NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS image_path text;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS file_mime text;
CREATE INDEX IF NOT EXISTS chat_messages_pinned_idx ON chat_messages (pinned_at) WHERE pinned_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_reactions (
  id serial PRIMARY KEY,
  message_id integer NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  actor_key text NOT NULL,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_reactions_unique_idx ON chat_reactions (message_id, actor_key, kind);

CREATE TABLE IF NOT EXISTS chat_notes (
  id serial PRIMARY KEY,
  message_id integer NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  kind text NOT NULL,
  text text NOT NULL,
  task_id integer REFERENCES tasks(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE chat_notes ADD COLUMN IF NOT EXISTS date text;
CREATE INDEX IF NOT EXISTS chat_notes_status_idx ON chat_notes (status, created_at);

CREATE TABLE IF NOT EXISTS followups (
  id serial PRIMARY KEY,
  target_type text NOT NULL DEFAULT 'owner',
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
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

CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY,
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  task_id integer REFERENCES tasks(id) ON DELETE SET NULL,
  amount text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'paid',
  paid_at text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_member_idx ON payments (member_id);
CREATE INDEX IF NOT EXISTS payments_created_idx ON payments (created_at);

CREATE TABLE IF NOT EXISTS support_sessions (
  id serial PRIMARY KEY,
  token text NOT NULL UNIQUE,
  member_id integer REFERENCES members(id) ON DELETE CASCADE,
  member_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  ready_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS support_sessions_status_idx ON support_sessions (status, created_at);
-- Remove columns left behind by retired desktop-control implementations.
ALTER TABLE support_sessions DROP COLUMN IF EXISTS agent_os;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS agent_host;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS help_code;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS help_code_at;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS rustdesk_id;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS rustdesk_password;
ALTER TABLE support_sessions DROP COLUMN IF EXISTS permanent;

CREATE TABLE IF NOT EXISTS call_invites (
  id serial PRIMARY KEY,
  token text NOT NULL UNIQUE,
  member_id integer REFERENCES members(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  opened_at timestamptz
);
CREATE INDEX IF NOT EXISTS call_invites_member_idx ON call_invites (member_id, created_at);

CREATE TABLE IF NOT EXISTS activity (
  id serial PRIMARY KEY,
  type text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_created_idx ON activity (created_at);

CREATE TABLE IF NOT EXISTS gonok_learned (
  id serial PRIMARY KEY,
  question text NOT NULL,
  intent text,
  answer text,
  source text NOT NULL DEFAULT 'asked',
  times_used integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS gonok_learned_question_idx ON gonok_learned (question);
CREATE INDEX IF NOT EXISTS gonok_learned_intent_idx ON gonok_learned (intent);

CREATE TABLE IF NOT EXISTS job_runs (
  key text PRIMARY KEY,
  ran_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kudos (
  id serial PRIMARY KEY,
  member_id integer REFERENCES members(id) ON DELETE SET NULL,
  from_name text NOT NULL,
  reason text NOT NULL,
  shared_in_team boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kudos_member_idx ON kudos (member_id);

-- The owner's private notes (leads, ideas, things for later). Admin-only; nothing else reads this.
CREATE TABLE IF NOT EXISTS owner_notes (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  tags text NOT NULL DEFAULT '',
  pinned boolean NOT NULL DEFAULT false,
  done boolean NOT NULL DEFAULT false,
  done_at timestamptz,
  remind_on text NOT NULL DEFAULT '',
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- A note can carry a date; on that morning the scheduler messages the owner with it (once).
ALTER TABLE owner_notes ADD COLUMN IF NOT EXISTS remind_on text NOT NULL DEFAULT '';
ALTER TABLE owner_notes ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
-- Chitti's memory: what the owner asked Chitti to keep in mind.
CREATE TABLE IF NOT EXISTS memories (
  id serial PRIMARY KEY,
  kind text NOT NULL DEFAULT 'note',
  text text NOT NULL,
  subject_kind text,
  subject_id integer,
  source text NOT NULL DEFAULT 'dashboard',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

-- Workspaces that used an earlier Chitti keep a table of this name with different columns
-- (id, category, content, created_at). CREATE TABLE IF NOT EXISTS leaves it exactly as it is,
-- so the columns the memory needs are added here and the old notes are carried over into them.
-- This runs at every start and changes nothing once it is done. Without it, the index below
-- failed on those workspaces ("column subject_kind does not exist") and Chitti could not start
-- on its own database.
ALTER TABLE memories ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'note';
ALTER TABLE memories ADD COLUMN IF NOT EXISTS text text;
ALTER TABLE memories ADD COLUMN IF NOT EXISTS subject_kind text;
ALTER TABLE memories ADD COLUMN IF NOT EXISTS subject_id integer;
ALTER TABLE memories ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'dashboard';
ALTER TABLE memories ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE memories ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE memories ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE memories ALTER COLUMN created_at SET DEFAULT now();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'memories' AND column_name = 'content'
  ) THEN
    -- A note from the earlier table, in the owner's own words, becomes a memory of kind note.
    UPDATE memories
    SET text = btrim(content),
        kind = CASE WHEN category IN ('note', 'fact', 'decision', 'preference') THEN category ELSE 'note' END
    WHERE text IS NULL;
    -- The earlier columns stay, so nothing of the owner's is deleted. They may only no longer
    -- refuse a new memory, which does not fill them.
    ALTER TABLE memories ALTER COLUMN category DROP NOT NULL;
    ALTER TABLE memories ALTER COLUMN content DROP NOT NULL;
  END IF;

  -- An earlier table may number its rows without a sequence, or not mark the id as the key.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'memories' AND column_name = 'id' AND column_default IS NULL
  ) THEN
    CREATE SEQUENCE IF NOT EXISTS memories_id_seq;
    ALTER TABLE memories ALTER COLUMN id SET DEFAULT nextval('memories_id_seq');
    -- Number new memories after the highest id the earlier table already used.
    PERFORM setval('memories_id_seq', COALESCE((SELECT MAX(id) FROM memories), 0) + 1, false);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'memories'::regclass AND contype = 'p')
     AND NOT EXISTS (SELECT 1 FROM memories GROUP BY id HAVING count(*) > 1) THEN
    ALTER TABLE memories ADD PRIMARY KEY (id);
  END IF;
END $$;

-- Every memory has text; a note from the earlier table that was left blank is kept but archived.
UPDATE memories SET text = '' WHERE text IS NULL;
UPDATE memories SET archived_at = now() WHERE btrim(text) = '' AND archived_at IS NULL;
ALTER TABLE memories ALTER COLUMN text SET NOT NULL;

CREATE INDEX IF NOT EXISTS memories_subject_idx ON memories (subject_kind, subject_id);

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
ALTER TABLE members ADD COLUMN IF NOT EXISTS key_strengths text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS portal_token text;
-- Profile pictures: a small square data URL so they travel with the JSON backup.
ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';
-- A teammate's optional second WhatsApp number: notifications go to both numbers.
ALTER TABLE members ADD COLUMN IF NOT EXISTS phone2 text NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS members_portal_token_idx ON members (portal_token);
-- Two members must never share a second number (empty string means "no second number").
CREATE UNIQUE INDEX IF NOT EXISTS members_phone2_idx ON members (phone2) WHERE phone2 <> '';
ALTER TABLE threads ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repeat_kind text NOT NULL DEFAULT 'none';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id integer REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS milestone_id integer REFERENCES milestones(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS resources jsonb NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks (project_id);
CREATE INDEX IF NOT EXISTS tasks_client_idx ON tasks (client_id);
ALTER TABLE followups ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE CASCADE;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS auto_progress boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS checkin_everyday boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS public_url text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_email text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_app_password text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_auto_sync boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS gmail_last_synced_at timestamptz;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_url text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_api_key text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS evolution_instance text NOT NULL DEFAULT 'chitti';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS admin_password text NOT NULL DEFAULT '64325319';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS cache_auto_clean boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS cache_keep_days integer NOT NULL DEFAULT 30;
-- How often the automatic cache cleaner wakes up. 5 seconds is the default the owner asked for.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS cache_auto_interval_sec integer NOT NULL DEFAULT 5;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS cache_last_run_at timestamptz;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS cache_last_report text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS quiet_whatsapp_applied boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS member_auto_reply boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS chat_notify_team boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS webhook_secret text NOT NULL DEFAULT '';
UPDATE settings SET whatsapp_mode = 'dedicated' WHERE whatsapp_mode <> 'dedicated';
UPDATE settings
SET checkin_enabled = false,
    reminder_enabled = false,
    allow_coordination = false,
    auto_introduce = false,
    quiet_whatsapp_applied = true
WHERE id = 1 AND quiet_whatsapp_applied = false;
UPDATE deploy_targets SET notify_team = false, auto_deploy = false WHERE name = 'Chitti Core';
-- Chitti's chat feature is gone: nobody's messages are answered by a bot any more.
UPDATE settings SET member_auto_reply = false WHERE member_auto_reply = true;

-- Old workspaces described a client's work in one text field. Turn each of those into a real
-- project row (idempotent), plus a milestone from the client's "next milestone" line.
INSERT INTO projects (name, client_id, status)
SELECT trim(c.project), c.id,
       CASE
         WHEN c.status = 'completed' THEN 'completed'
         WHEN c.status = 'paused' THEN 'on_hold'
         WHEN c.status = 'lead' THEN 'planned'
         ELSE 'active'
       END
FROM clients c
WHERE trim(c.project) <> ''
  AND trim(c.project) <> '-'
  AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.client_id = c.id AND lower(p.name) = lower(trim(c.project)));

INSERT INTO milestones (project_id, title)
SELECT p.id, trim(c.next_milestone)
FROM clients c
JOIN projects p ON p.client_id = c.id AND lower(p.name) = lower(trim(c.project))
WHERE trim(c.next_milestone) <> ''
  AND NOT EXISTS (SELECT 1 FROM milestones m WHERE m.project_id = p.id AND lower(m.title) = lower(trim(c.next_milestone)));

-- Attach existing tasks to the client's project when that client has exactly one.
UPDATE tasks t
SET project_id = p.id
FROM projects p
WHERE t.project_id IS NULL
  AND t.client_id = p.client_id
  AND (SELECT count(*) FROM projects p2 WHERE p2.client_id = p.client_id) = 1;

-- Removing a teammate keeps their work behind. These member_id columns were born
-- NOT NULL with ON DELETE CASCADE, which took updates, check-ins, kudos, payments and
-- follow-ups away with the person. They now detach instead (member_id -> null): the
-- records survive for reports and backups, and work items can be given to someone else.
ALTER TABLE checkins ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE updates ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE payments ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE kudos ALTER COLUMN member_id DROP NOT NULL;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conrelid::regclass::text AS tbl, con.conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.contype = 'f'
      AND con.confrelid = 'members'::regclass
      AND att.attname = 'member_id'
      AND con.conrelid::regclass::text IN ('checkins', 'updates', 'followups', 'payments', 'kudos')
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL', r.tbl, r.conname);
  END LOOP;
END $$;
`;

/**
 * One-time removal of the old AI teammates and every row that belonged to them.
 * Runs only while the `is_ai` column still exists, i.e. on workspaces created before
 * Chitti dropped its AI roster. Real team members, clients and tasks are untouched.
 */
const AI_ROSTER_PURGE_SQL = `
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'members' AND column_name = 'is_ai'
  ) THEN
    DELETE FROM messages WHERE thread_id IN (
      SELECT t.id FROM threads t JOIN members m ON m.id = t.member_id WHERE m.is_ai
    );
    DELETE FROM threads WHERE member_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM updates WHERE member_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM checkins WHERE member_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM kudos WHERE member_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM followups WHERE member_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM tasks WHERE assignee_id IN (SELECT id FROM members WHERE is_ai);
    DELETE FROM members WHERE is_ai;
    ALTER TABLE members DROP COLUMN IF EXISTS is_ai;
    ALTER TABLE members DROP COLUMN IF EXISTS ai_specialty;
    ALTER TABLE members DROP COLUMN IF EXISTS ai_stack;
    ALTER TABLE members DROP COLUMN IF EXISTS seniority_tier;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'settings' AND column_name = 'ai_api_key'
  ) THEN
    ALTER TABLE settings DROP COLUMN IF EXISTS ai_api_key;
    ALTER TABLE settings DROP COLUMN IF EXISTS super_brain_mode;
    ALTER TABLE settings DROP COLUMN IF EXISTS model;
    ALTER TABLE settings DROP COLUMN IF EXISTS temperature;
    ALTER TABLE threads DROP COLUMN IF EXISTS category;
    ALTER TABLE threads DROP COLUMN IF EXISTS urgency;
    ALTER TABLE threads DROP COLUMN IF EXISTS summary;
    ALTER TABLE threads DROP COLUMN IF EXISTS suggested_reply;
    ALTER TABLE threads DROP COLUMN IF EXISTS last_auto_reply_at;
  END IF;
END $$;

UPDATE settings
SET context = 'RansTech Digital is a digital agency based in Dhaka. Ratul Bin leads the team, and Chitti helps him keep the team, clients and tasks in order.'
WHERE context LIKE 'Chitti is the Founder of RansTech Digital, an elite Bangladeshi AI native agency%';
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

/** True while the OS says the process exists (EPERM counts: it exists, we just cannot signal it). */
function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function openPgliteWithRecovery(dataDir: string): Promise<PGlite> {
  if (globalForDb.__chittiPglite) {
    await globalForDb.__chittiPglite.waitReady;
    return globalForDb.__chittiPglite;
  }
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pidFile = path.join(dataDir, "postmaster.pid");
  if (fs.existsSync(pidFile)) {
    // A pid file whose process is still alive means the store is in use right now. Opening it
    // here would run two databases in one directory, and the old code's blind unlink plus
    // park-on-failure swapped a live workspace for an empty one. Refuse instead: the store is
    // not ours to touch. A dead pid is a crash leftover — that one goes.
    const holder = Number(fs.readFileSync(pidFile, "utf8").split("\n")[0]?.trim());
    if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && processIsAlive(holder)) {
      throw new Error(
        `The local store at ${dataDir} is in use by another Chitti process (pid ${holder}). Stop that process first — this one will not touch its data.`,
      );
    }
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore
    }
  }
  // A store that survived an unclean shutdown often needs a moment to settle; give it a few
  // tries before the only remaining option — parking it aside and starting empty.
  let openError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const pg = await PGlite.create(dataDir);
      globalForDb.__chittiPglite = pg;
      registerGracefulShutdown(pg);
      return pg;
    } catch (err) {
      openError = err;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
  {
    const err = openError;
    // Never destroy the store: a crashed process must not look like "brand new workspace".
    // Move it aside so the owner can still pull data out of it (or restore a backup zip).
    const parked = `${dataDir}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    console.warn(
      `[chitti] Local store could not be opened after an unclean shutdown. Moving it aside to ${parked} and starting empty — restore a backup from Settings if you need that data:`,
      err instanceof Error ? err.message : err,
    );
    try {
      if (fs.existsSync(dataDir)) fs.renameSync(dataDir, parked);
    } catch (moveErr) {
      console.warn("[chitti] Could not move the unreadable store aside:", moveErr instanceof Error ? moveErr.message : moveErr);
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
      await pool.query(SEQUENCE_SYNC_SQL).catch((err: unknown) => {
        console.warn("[chitti] sequence sync skipped:", err instanceof Error ? err.message : err);
      });
      await pool.query(AI_ROSTER_PURGE_SQL).catch((err: unknown) => {
        console.warn("[chitti] AI roster purge skipped:", err instanceof Error ? err.message : err);
      });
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

/**
 * Rows imported with explicit ids (a restore, a migration, a hand-run script) leave the serial
 * sequences behind, and the very next insert dies with "duplicate key … tasks_pkey". This moves
 * every sequence forward to its table's highest id — never backwards — so that cannot happen.
 */
export const SEQUENCE_SYNC_SQL = `
DO $$
DECLARE r record; max_id bigint; last_id bigint;
BEGIN
  FOR r IN
    SELECT c.relname AS tbl, a.attname AS col,
           pg_get_serial_sequence(quote_ident(c.relname), a.attname) AS seq
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
      AND pg_get_serial_sequence(quote_ident(c.relname), a.attname) IS NOT NULL
  LOOP
    EXECUTE format('SELECT COALESCE(MAX(%I), 0) FROM %I', r.col, r.tbl) INTO max_id;
    EXECUTE format('SELECT last_value FROM %s', r.seq) INTO last_id;
    IF max_id > last_id THEN
      EXECUTE format('SELECT setval(%L, %s)', r.seq, max_id);
    END IF;
  END LOOP;
END $$;
`;

const SCHEMA_HASH = BOOTSTRAP_SQL.length;

async function bootstrapDb(): Promise<void> {
  if (poolClient) {
    // Every deploy restarts the app right next to its database, and the database can take a
    // moment to accept connections again. Give it a few tries before concluding anything.
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        await poolClient.init();
        globalForDb.__chittiDrizzle = poolClient.db;
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`[chitti] PostgreSQL not ready yet (try ${attempt} of 4):`, err instanceof Error ? err.message : err);
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
    // Never stand in for the owner's data with an empty local store. A workspace that looks
    // emptied is worse than a server that says it cannot reach its database: the owner would
    // think their work is gone, and anything typed meanwhile would be written to the wrong
    // place. Failing here fails /api/health, so a deploy rolls back instead of going live on
    // nothing. Once the database is reachable again, a restart picks it straight back up.
    console.error(
      "[chitti] Chitti could not start on PostgreSQL (the reason is in the lines above), and DATABASE_URL points to it. Not falling back to an empty local store: the owner would see a workspace with nothing in it. Fix the cause, then restart Chitti.",
    );
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }
  const dataDir = databaseUrl.startsWith("pglite://")
    ? databaseUrl.replace(/^pglite:\/\//, "")
    : path.join(process.cwd(), ".cache", "chitti-pgdata");
  const pg = await openPgliteWithRecovery(dataDir);
  globalForDb.__chittiDrizzle = drizzlePglite(pg, { schema }) as unknown as DbInstance;
  await pg.exec(BOOTSTRAP_SQL);
  await pg.exec(SEQUENCE_SYNC_SQL).catch((err: unknown) => {
    console.warn("[chitti] sequence sync skipped:", err instanceof Error ? err.message : err);
  });
  await pg.exec(AI_ROSTER_PURGE_SQL).catch((err: unknown) => {
    console.warn("[chitti] AI roster purge skipped:", err instanceof Error ? err.message : err);
  });
}

export function ensureDb(): Promise<void> {
  if (!globalForDb.__chittiSchemaReady || globalForDb.__chittiSchemaHash !== SCHEMA_HASH) {
    globalForDb.__chittiSchemaHash = SCHEMA_HASH;
    globalForDb.__chittiSchemaReady = (async () => {
      try {
        await bootstrapDb();
      } catch (first) {
        // A cold start can hiccup once while the embedded store is still being opened for the
        // first time. One quiet retry keeps that off the user's screen; a real fault still surfaces.
        console.warn("[chitti] database bootstrap failed once, retrying:", first instanceof Error ? first.message : first);
        await new Promise((resolve) => setTimeout(resolve, 250));
        await bootstrapDb();
      }
    })().catch((err) => {
      globalForDb.__chittiSchemaReady = undefined;
      throw err;
    });
  }
  return globalForDb.__chittiSchemaReady;
}
