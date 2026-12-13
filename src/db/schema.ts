import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type ThreadKind = "owner" | "member" | "client" | "contact";
export type Direction = "in" | "out";
export type MessageKind =
  | "chat"
  | "checkin"
  | "reminder"
  | "summary"
  | "broadcast"
  | "coordination"
  | "task"
  | "alert"
  | "manual"
  | "auto_reply"
  | "intro"
  | "relay"
  | "followup"
  | "kudos"
  | "meeting"
  | "deploy"
  | "client_update"
  | "payment_reminder"
  | "progress"
  | "payment";
export type UpdateStatus = "On Track" | "In Progress" | "Blocked" | "Completed";
export type TaskStatus = "todo" | "in_progress" | "blocked" | "done";
export type Priority = "low" | "medium" | "high" | "urgent";
/** One entry of a task's "Resource" section: a named link to the doc, design or repo it needs. */
export type TaskResource = { title: string; url: string };
export type FollowupTarget = "owner" | "member" | "client" | "contact";
export type ClientStatus = "lead" | "onboarding" | "active" | "retainer" | "completed" | "paused";
export type ClientInvoiceStatus = "none" | "draft" | "pending" | "paid" | "overdue";
export type ProjectStatus = "planned" | "active" | "on_hold" | "completed" | "archived";
export type MilestoneStatus = "open" | "done";

export type MessageMeta = {
  error?: string;
  deliveryError?: string;
  /** Set when the teammate's second WhatsApp number did not get this message. */
  phone2Error?: string;
  mediaType?: string;
  type?: string;
  simulated?: boolean;
  forwarded?: boolean;
  originalDraft?: string;
  polished?: boolean;
  /** Set on the WhatsApp message that carries a remote-support link. */
  support?: string;
  /** Set on a message that invites someone into a video call. */
  call?: string;
  /** Set on the WhatsApp copy of an owner's team chat post. */
  chatPost?: boolean;
  /** Set on the reminder that sends a dated Owner note back to the owner. */
  ownerNoteId?: number;
};


const ts = (name: string) => timestamp(name, { withTimezone: true });

/** Single row (id = 1): who the boss is and the daily routine. */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  assistantName: text("assistant_name").notNull().default("Chitti"),
  ownerName: text("owner_name").notNull().default(""),
  ownerPhone: text("owner_phone").notNull().default(""),
  companyName: text("company_name").notNull().default("My Team"),
  context: text("context").notNull().default(""),
  timezone: text("timezone").notNull().default("Asia/Dhaka"),
  workdays: text("workdays").notNull().default("0,1,2,3,4"),
  checkinTime: text("checkin_time").notNull().default("10:00"),
  reminderTime: text("reminder_time").notNull().default("13:00"),
  summaryTime: text("summary_time").notNull().default("19:00"),
  checkinEnabled: boolean("checkin_enabled").notNull().default(false),
  reminderEnabled: boolean("reminder_enabled").notNull().default(false),
  summaryEnabled: boolean("summary_enabled").notNull().default(true),
  summaryEveryday: boolean("summary_everyday").notNull().default(true),
  /** Read a teammate's WhatsApp reply and move their tasks without being asked. */
  autoProgress: boolean("auto_progress").notNull().default(true),
  /** Ask for the daily update on days off too, not only on working days. */
  checkinEveryday: boolean("checkin_everyday").notNull().default(true),
  /** Public address of this app, saved when the WhatsApp webhook is pointed at it. */
  publicUrl: text("public_url").notNull().default(""),
  checkinMessage: text("checkin_message").notNull().default(""),
  managerStyle: text("manager_style").notNull().default("balanced"),
  allowCoordination: boolean("allow_coordination").notNull().default(false),
  inboxMode: text("inbox_mode").notNull().default("smart"),
  alertUrgent: boolean("alert_urgent").notNull().default(true),
  /** Always "dedicated": Chitti chats from its own WhatsApp number, never the owner's. */
  whatsappMode: text("whatsapp_mode").notNull().default("dedicated"),
  autoIntroduce: boolean("auto_introduce").notNull().default(false),
  /** Retained for old workspaces only. Chitti no longer chats back, so nothing reads this. */
  memberAutoReply: boolean("member_auto_reply").notNull().default(false),
  /** When the owner posts in the team chat, every teammate also gets it on WhatsApp. */
  chatNotifyTeam: boolean("chat_notify_team").notNull().default(true),
  chittiNumber: text("chitti_number").notNull().default(""),
  chittiProfileName: text("chitti_profile_name").notNull().default(""),
  waState: text("wa_state").notNull().default(""),
  waCheckedAt: ts("wa_checked_at"),
  welcomedAt: ts("welcomed_at"),
  gmailEmail: text("gmail_email").notNull().default(""),
  gmailAppPassword: text("gmail_app_password").notNull().default(""),
  gmailAutoSync: boolean("gmail_auto_sync").notNull().default(false),
  gmailLastSyncedAt: ts("gmail_last_synced_at"),
  evolutionUrl: text("evolution_url").notNull().default(""),
  evolutionApiKey: text("evolution_api_key").notNull().default(""),
  evolutionInstance: text("evolution_instance").notNull().default("chitti"),
  adminPassword: text("admin_password").notNull().default("64325319"),
  /** Automatic housekeeping: leftover uploads, orphaned recording files, old deploy logs. */
  cacheAutoClean: boolean("cache_auto_clean").notNull().default(true),
  /** How many days of deploy-run logs to keep before trimming the blob (rows stay). */
  cacheKeepDays: integer("cache_keep_days").notNull().default(30),
  /** How often the automatic cleaner runs, in seconds (it only does work when something is due). */
  cacheAutoIntervalSec: integer("cache_auto_interval_sec").notNull().default(5),
  cacheLastRunAt: ts("cache_last_run_at"),
  cacheLastReport: text("cache_last_report").notNull().default(""),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  /** Secret Evolution must send with every webhook call; minted on first use when WEBHOOK_SECRET is not set. */
  webhookSecret: text("webhook_secret").notNull().default(""),
});

export const members = pgTable(
  "members",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    /**
     * Optional second WhatsApp number. Check-ins, reminders, task notices and broadcasts are
     * sent to both numbers, so a teammate who carries two phones gets every notification twice.
     * Empty when the member has only one number.
     */
    phone2: text("phone2").notNull().default(""),
    /** Profile picture as a small data URL (square, ~256px); empty = initials. */
    avatar: text("avatar").notNull().default(""),
    role: text("role").notNull().default(""),
    department: text("department").notNull().default("General"),
    experienceYears: integer("experience_years").notNull().default(15),
    keyStrengths: text("key_strengths").notNull().default(""),
    responsibilities: text("responsibilities").notNull().default(""),
    active: boolean("active").notNull().default(true),
    leaveUntil: text("leave_until"),
    leaveReason: text("leave_reason").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastMessageAt: ts("last_message_at"),
    introducedAt: ts("introduced_at"),
    /** Secret for the read-only portal link the teammate gets on WhatsApp. */
    portalToken: text("portal_token"),
  },
  (t) => [
    uniqueIndex("members_phone_idx").on(t.phone),
    // Two members must never share a second number; the empty string is not a number, so
    // members without one are left alone.
    uniqueIndex("members_phone2_idx").on(t.phone2).where(sql`${t.phone2} <> ''`),
  ],
);

/** Clients that Chitti represents and manages directly alongside the owner. */
export const clients = pgTable(
  "clients",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    /** Logo or contact photo as a small data URL (square, ~256px); empty = initials. */
    avatar: text("avatar").notNull().default(""),
    company: text("company").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    project: text("project").notNull().default(""),
    status: text("status").$type<ClientStatus>().notNull().default("active"),
    retainerAmount: text("retainer_amount").notNull().default(""),
    invoiceAmount: text("invoice_amount").notNull().default(""),
    invoiceStatus: text("invoice_status").$type<ClientInvoiceStatus>().notNull().default("none"),
    invoiceDueDate: text("invoice_due_date"),
    nextMilestone: text("next_milestone").notNull().default(""),
    notes: text("notes").notNull().default(""),
    autoReply: boolean("auto_reply").notNull().default(true),
    active: boolean("active").notNull().default(true),
    lastContactAt: ts("last_contact_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("clients_phone_idx").on(t.phone), index("clients_status_idx").on(t.status)],
);

/** One WhatsApp chat (with the owner, a team member, a dedicated client, or an outside contact). */
export const threads = pgTable(
  "threads",
  {
    id: serial("id").primaryKey(),
    jid: text("jid").notNull(),
    phone: text("phone").notNull().default(""),
    name: text("name").notNull().default(""),
    kind: text("kind").$type<ThreadKind>().notNull().default("contact"),
    memberId: integer("member_id").references(() => members.id, { onDelete: "set null" }),
    clientId: integer("client_id").references(() => clients.id, { onDelete: "set null" }),
    unread: integer("unread").notNull().default(0),
    needsAttention: boolean("needs_attention").notNull().default(false),
    lastMessageAt: ts("last_message_at").notNull().defaultNow(),
    lastPreview: text("last_preview"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("threads_jid_idx").on(t.jid), index("threads_last_idx").on(t.lastMessageAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    threadId: integer("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    direction: text("direction").$type<Direction>().notNull(),
    kind: text("kind").$type<MessageKind>().notNull().default("chat"),
    content: text("content").notNull(),
    externalId: text("external_id"),
    delivery: text("delivery"),
    meta: jsonb("meta").$type<MessageMeta>(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("messages_thread_idx").on(t.threadId), uniqueIndex("messages_external_idx").on(t.externalId)],
);

/** Daily check-in state per member (drives reminders and "missing update" detection). */
export const checkins = pgTable(
  "checkins",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    sentAt: ts("sent_at"),
    remindedAt: ts("reminded_at"),
    respondedAt: ts("responded_at"),
    status: text("status").notNull().default("pending"),
  },
  (t) => [uniqueIndex("checkins_member_date_idx").on(t.memberId, t.date)],
);

/** Work updates — the same columns as the original Chitti Google Sheet. */
export const updates = pgTable(
  "updates",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    completed: text("completed").notNull().default("None"),
    inProgress: text("in_progress").notNull().default("None"),
    blockers: text("blockers").notNull().default("None"),
    status: text("status").$type<UpdateStatus>().notNull().default("In Progress"),
    quality: integer("quality"),
    assessment: text("assessment"),
    rawMessage: text("raw_message").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("updates_member_date_idx").on(t.memberId, t.date), index("updates_date_idx").on(t.date)],
);

/** A body of work for one client, owned by one teammate, with milestones and tasks under it. */
export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    clientId: integer("client_id").references(() => clients.id, { onDelete: "set null" }),
    leadId: integer("lead_id").references(() => members.id, { onDelete: "set null" }),
    description: text("description").notNull().default(""),
    status: text("status").$type<ProjectStatus>().notNull().default("active"),
    priority: text("priority").$type<Priority>().notNull().default("medium"),
    startDate: text("start_date"),
    dueDate: text("due_date"),
    budget: text("budget").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
  },
  (t) => [
    index("projects_client_idx").on(t.clientId),
    index("projects_status_idx").on(t.status),
    index("projects_lead_idx").on(t.leadId),
  ],
);

/** A dated checkpoint inside a project (design sign-off, launch, monthly report…). */
export const milestones = pgTable(
  "milestones",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueDate: text("due_date"),
    status: text("status").$type<MilestoneStatus>().notNull().default("open"),
    notes: text("notes").notNull().default(""),
    completedAt: ts("completed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("milestones_project_idx").on(t.projectId), index("milestones_due_idx").on(t.status, t.dueDate)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** The "Resource" section of the task form: [{ title, url }], shown above the description. */
    resources: jsonb("resources").$type<TaskResource[]>().notNull().default(sql`'[]'::jsonb`),
    assigneeId: integer("assignee_id").references(() => members.id, { onDelete: "set null" }),
    clientId: integer("client_id").references(() => clients.id, { onDelete: "set null" }),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    milestoneId: integer("milestone_id").references(() => milestones.id, { onDelete: "set null" }),
    status: text("status").$type<TaskStatus>().notNull().default("todo"),
    priority: text("priority").$type<Priority>().notNull().default("medium"),
    dueDate: text("due_date"),
    createdBy: text("created_by").notNull().default("owner"),
    lastNote: text("last_note"),
    /** none | daily | weekly | monthly — finishing it schedules the next one. */
    repeatKind: text("repeat_kind").notNull().default("none"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
    completedDate: text("completed_date"),
  },
  (t) => [
    index("tasks_assignee_idx").on(t.assigneeId),
    index("tasks_client_idx").on(t.clientId),
    index("tasks_project_idx").on(t.projectId),
  ],
);

/**
 * Everyone a task is assigned to. `tasks.assigneeId` stays the lead (the first name on the
 * task, and what the board and the briefs lead with); this table is the whole set, so a task
 * can be shared by a developer and a designer and both get the brief, the check-in and the
 * portal entry. The lead is always in this set.
 */
export const taskAssignees = pgTable(
  "task_assignees",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("task_assignees_uniq").on(t.taskId, t.memberId), index("task_assignees_member_idx").on(t.memberId)],
);

/**
 * The team chat: one conversation everyone at the agency is in, on the dashboard and in each
 * teammate's portal. Every line keeps the author's name and job title as it was, so a role
 * change later does not rewrite history; Chitti's lines carry no member.
 */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    authorKind: text("author_kind").$type<"member" | "owner" | "chitti">().notNull(),
    memberId: integer("member_id").references(() => members.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    /** Job title at the time of writing ("Developer", "Design", "Owner"). */
    role: text("role").notNull().default(""),
    content: text("content").notNull(),
    /** "chat" is something a person said; "note" was a short automatic line (kept so old rows still read). */
    kind: text("kind").$type<"chat" | "note">().notNull().default("chat"),
    createdAt: ts("created_at").notNull().defaultNow(),
    /** The message this one answers, with its text shown above the reply. */
    replyToId: integer("reply_to_id").references((): AnyPgColumn => chatMessages.id, { onDelete: "set null" }),
    /** The file shared with the message (photo, video, document); it lives under data/chat, this is its stored name. */
    imagePath: text("image_path"),
    /** The name the sender gave the file ("Contract.pdf"), kept for the download line. */
    fileName: text("file_name"),
    /** What the file actually is ("video/mp4"); decides how the bubble renders and how it is served. */
    fileMime: text("file_mime"),
    editedAt: ts("edited_at"),
    /** Soft delete: the line stays as "This message was removed" so replies still make sense. */
    deletedAt: ts("deleted_at"),
    /** The one line the owner pinned to the top of the chat for everyone. */
    pinnedAt: ts("pinned_at"),
  },
  (t) => [index("chat_messages_created_idx").on(t.createdAt)],
);

/** Who put which icon on a message. `actorKey` is "owner" or "m:<member id>". */
export const chatReactions = pgTable(
  "chat_reactions",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id").references(() => chatMessages.id, { onDelete: "cascade" }).notNull(),
    actorKey: text("actor_key").notNull(),
    kind: text("kind").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("chat_reactions_unique_idx").on(t.messageId, t.actorKey, t.kind)],
);

/** Chitti's memory of the chat: what it noticed in a message and whether it still matters. */
export const chatNotes = pgTable(
  "chat_notes",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id").references(() => chatMessages.id, { onDelete: "cascade" }).notNull(),
    memberId: integer("member_id").references(() => members.id, { onDelete: "set null" }),
    /** blocker | done | question | progress */
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    /** open until the owner notes it, the task is marked done, or the owner answers in the chat. */
    status: text("status").$type<"open" | "resolved" | "dismissed">().notNull().default("open"),
    /** For an "away" memory: the day it applies to (late today, leave tomorrow). */
    date: text("date"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("chat_notes_status_idx").on(t.status, t.createdAt)],
);

/** Scheduled follow-ups & reminders for the boss, teammates, clients, or contacts. */
export const followups = pgTable(
  "followups",
  {
    id: serial("id").primaryKey(),
    targetType: text("target_type").$type<FollowupTarget>().notNull().default("owner"),
    memberId: integer("member_id").references(() => members.id, { onDelete: "cascade" }),
    clientId: integer("client_id").references(() => clients.id, { onDelete: "cascade" }),
    phone: text("phone").notNull().default(""),
    name: text("name").notNull().default(""),
    note: text("note").notNull(),
    dueDate: text("due_date").notNull(),
    dueTime: text("due_time").notNull().default("10:00"),
    status: text("status").notNull().default("pending"),
    sentAt: ts("sent_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("followups_due_idx").on(t.status, t.dueDate)],
);

/** Money paid (or owed) to a teammate, usually against the task that earned it. */
export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    amount: text("amount").notNull().default(""),
    note: text("note").notNull().default(""),
    status: text("status").notNull().default("paid"),
    paidAt: text("paid_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("payments_member_idx").on(t.memberId), index("payments_created_idx").on(t.createdAt)],
);

/** Team kudos & peer/manager appreciations. */
export const kudos = pgTable(
  "kudos",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    fromName: text("from_name").notNull(),
    reason: text("reason").notNull(),
    sharedInTeam: boolean("shared_in_team").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("kudos_member_idx").on(t.memberId)],
);

export const activity = pgTable(
  "activity",
  {
    id: serial("id").primaryKey(),
    type: text("type").notNull(),
    text: text("text").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("activity_created_idx").on(t.createdAt)],
);

/**
 * Gonok's learning loop — one row per question he knows. Either the question → intent he
 * understood (so the same idea in new words routes the same way), the question → answer the
 * owner taught him (served before he gives up), or a miss: understood by nobody yet, waiting
 * to be taught or to become answerable. Matching is token overlap — no model calls, the same
 * rule-based philosophy as the rest of Chitti.
 */
export const gonokLearned = pgTable(
  "gonok_learned",
  {
    id: serial("id").primaryKey(),
    /** Lowercased, punctuation off — the form every comparison runs on. */
    question: text("question").notNull(),
    /** The intent the question resolved to, when it is one he knows. Null while it is a miss. */
    intent: text("intent"),
    /** The answer the owner taught, when there is one. */
    answer: text("answer"),
    /** asked | miss | taught — how this row got here. */
    source: text("source").notNull().default("asked"),
    /** How many times this row answered or routed a question. */
    timesUsed: integer("times_used").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("gonok_learned_question_idx").on(t.question), index("gonok_learned_intent_idx").on(t.intent)],
);

/** Idempotency for scheduled jobs, e.g. "checkin:2026-11-27". */
export const jobRuns = pgTable("job_runs", {
  key: text("key").primaryKey(),
  ranAt: ts("ran_at").notNull().defaultNow(),
});

export type DeployStatus = "queued" | "running" | "succeeded" | "failed" | "rolled_back";
export type DeployTrigger = "manual" | "chat" | "webhook" | "auto" | "rollback";

/** Deployment Targets / Projects managed by Chitti Auto Deploy. */
export const deployTargets = pgTable(
  "deploy_targets",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    repoUrl: text("repo_url").notNull().default(""),
    branch: text("branch").notNull().default("main"),
    environment: text("environment").notNull().default("production"),
    provider: text("provider").notNull().default("webhook"),
    deployHookUrl: text("deploy_hook_url").notNull().default(""),
    deployCommand: text("deploy_command").notNull().default(""),
    healthcheckUrl: text("healthcheck_url").notNull().default(""),
    autoDeploy: boolean("auto_deploy").notNull().default(true),
    autoRollback: boolean("auto_rollback").notNull().default(true),
    notifyTeam: boolean("notify_team").notNull().default(true),
    webhookSecret: text("webhook_secret").notNull().default(""),
    lastDeployedCommit: text("last_deployed_commit").notNull().default(""),
    lastHealthyCommit: text("last_healthy_commit").notNull().default(""),
    lastStatus: text("last_status").$type<DeployStatus | "idle">().notNull().default("idle"),
    lastDeployedAt: ts("last_deployed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("deploy_targets_created_idx").on(t.createdAt)],
);

/** Individual deployment runs, logs, healthcheck verification & rollback tracking. */
export const deployments = pgTable(
  "deployments",
  {
    id: serial("id").primaryKey(),
    targetId: integer("target_id")
      .notNull()
      .references(() => deployTargets.id, { onDelete: "cascade" }),
    targetName: text("target_name").notNull(),
    environment: text("environment").notNull().default("production"),
    branch: text("branch").notNull().default("main"),
    commitSha: text("commit_sha").notNull().default(""),
    commitMessage: text("commit_message").notNull().default(""),
    triggeredBy: text("triggered_by").$type<DeployTrigger>().notNull().default("manual"),
    actor: text("actor").notNull().default(""),
    status: text("status").$type<DeployStatus>().notNull().default("queued"),
    healthOk: boolean("health_ok"),
    durationMs: integer("duration_ms"),
    summary: text("summary").notNull().default(""),
    logs: text("logs").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("deployments_target_idx").on(t.targetId), index("deployments_created_idx").on(t.createdAt)],
);

/** Products, subscriptions, orders, invoices & licenses collected from Gmail or added to Super Brain. */
export const gmailProducts = pgTable(
  "gmail_products",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    vendor: text("vendor").notNull().default(""),
    category: text("category").notNull().default("software"),
    price: text("price").notNull().default(""),
    billingCycle: text("billing_cycle").notNull().default("one_time"),
    status: text("status").notNull().default("active"),
    orderRef: text("order_ref").notNull().default(""),
    renewalDate: text("renewal_date"),
    purchaseDate: text("purchase_date"),
    sourceSubject: text("source_subject").notNull().default(""),
    sourceFrom: text("source_from").notNull().default(""),
    sourceMessageId: text("source_message_id").notNull().default(""),
    summary: text("summary").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("gmail_products_created_idx").on(t.createdAt), index("gmail_products_vendor_idx").on(t.vendor)],
);

/** A browser-based screen-sharing request; the teammate always keeps control of their computer. */
export const supportSessions = pgTable(
  "support_sessions",
  {
    id: serial("id").primaryKey(),
    token: text("token").notNull().unique(),
    memberId: integer("member_id").references(() => members.id, { onDelete: "cascade" }),
    memberName: text("member_name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    note: text("note").notNull().default(""),
    status: text("status").notNull().default("pending"),
    createdAt: ts("created_at").notNull().defaultNow(),
    openedAt: ts("opened_at"),
    readyAt: ts("ready_at"),
    endedAt: ts("ended_at"),
  },
  (t) => [index("support_sessions_status_idx").on(t.status, t.createdAt)],
);

/** A one-tap video-call invitation sent to a teammate over WhatsApp. */
export const callInvites = pgTable(
  "call_invites",
  {
    id: serial("id").primaryKey(),
    token: text("token").notNull().unique(),
    memberId: integer("member_id").references(() => members.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at"),
    openedAt: ts("opened_at"),
  },
  (t) => [index("call_invites_member_idx").on(t.memberId, t.createdAt)],
);

/**
 * The owner's private notes: leads who may buy later, ideas, promises, things to remember.
 * Only the admin sign-in can reach them — never the team, the client portal or the WhatsApp bot.
 */
export const ownerNotes = pgTable("owner_notes", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  /** Comma-separated labels, e.g. "lead, follow up in January". */
  tags: text("tags").notNull().default(""),
  pinned: boolean("pinned").notNull().default(false),
  done: boolean("done").notNull().default(false),
  doneAt: ts("done_at"),
  /** Owner-local date (YYYY-MM-DD) to message the owner with this note; empty = no reminder. */
  remindOn: text("remind_on").notNull().default(""),
  /** Set once the reminder has been sent, so it goes out exactly once per date. */
  remindedAt: ts("reminded_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/**
 * Chitti's memory: things the owner told Chitti to keep in mind ("Acme prefers email", "we are
 * closed 16 December", "I like short answers"). Rule-based only: the text is kept as written and
 * tagged with who or what it is about when it names a teammate, a client or a project. Gonok and
 * the WhatsApp answers read it back when the question touches the same thing. Forgetting sets
 * archivedAt, so nothing is ever lost by accident.
 */
export type MemoryKind = "note" | "fact" | "decision" | "preference";
export type MemorySubjectKind = "member" | "client" | "project";
export type MemorySource = "whatsapp" | "gonok" | "dashboard";

export const memories = pgTable(
  "memories",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").$type<MemoryKind>().notNull().default("note"),
    /** The thing itself, in the owner's words. */
    text: text("text").notNull(),
    subjectKind: text("subject_kind").$type<MemorySubjectKind>(),
    subjectId: integer("subject_id"),
    source: text("source").$type<MemorySource>().notNull().default("dashboard"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    archivedAt: ts("archived_at"),
  },
  (t) => [index("memories_subject_idx").on(t.subjectKind, t.subjectId)],
);

export type Memory = typeof memories.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Thread = typeof threads.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Checkin = typeof checkins.$inferSelect;
export type Update = typeof updates.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type Followup = typeof followups.$inferSelect;
export type Kudo = typeof kudos.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type DeployTarget = typeof deployTargets.$inferSelect;
export type Deployment = typeof deployments.$inferSelect;
export type GmailProduct = typeof gmailProducts.$inferSelect;
export type Activity = typeof activity.$inferSelect;
export type SupportSession = typeof supportSessions.$inferSelect;
export type CallInvite = typeof callInvites.$inferSelect;
export type OwnerNote = typeof ownerNotes.$inferSelect;
