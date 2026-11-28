import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type ThreadKind = "owner" | "member" | "contact";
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
  | "meeting";
export type UpdateStatus = "On Track" | "In Progress" | "Blocked" | "Completed";
export type TaskStatus = "todo" | "in_progress" | "blocked" | "done";
export type Priority = "low" | "medium" | "high" | "urgent";
export type FollowupTarget = "owner" | "member" | "contact";

export type MessageMeta = {
  model?: string;
  usedAI?: boolean;
  error?: string;
  deliveryError?: string;
  mediaType?: string;
  type?: string;
  simulated?: boolean;
  forwarded?: boolean;
  originalDraft?: string;
  polished?: boolean;
};

export type SummaryStats = {
  members: number;
  submitted: number;
  blocked: number;
  missing: string[];
  onLeave?: string[];
  tasksDone: number;
  tasksOverdue: number;
  inbox: number;
  needsAttention: number;
};

const ts = (name: string) => timestamp(name, { withTimezone: true });

/** Single row (id = 1): who the boss is, the daily routine and AI behaviour. */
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
  checkinEnabled: boolean("checkin_enabled").notNull().default(true),
  reminderEnabled: boolean("reminder_enabled").notNull().default(true),
  summaryEnabled: boolean("summary_enabled").notNull().default(true),
  summaryEveryday: boolean("summary_everyday").notNull().default(true),
  checkinMessage: text("checkin_message").notNull().default(""),
  managerStyle: text("manager_style").notNull().default("balanced"),
  allowCoordination: boolean("allow_coordination").notNull().default(true),
  inboxMode: text("inbox_mode").notNull().default("smart"),
  alertUrgent: boolean("alert_urgent").notNull().default(true),
  model: text("model").notNull().default("deepseek/deepseek-chat"),
  temperature: real("temperature").notNull().default(0.3),
  /** "dedicated" = Option A (Chitti has its own number) · "personal" = Option B (runs on the owner's number). */
  whatsappMode: text("whatsapp_mode").notNull().default("dedicated"),
  autoIntroduce: boolean("auto_introduce").notNull().default(true),
  chittiNumber: text("chitti_number").notNull().default(""),
  chittiProfileName: text("chitti_profile_name").notNull().default(""),
  waState: text("wa_state").notNull().default(""),
  waCheckedAt: ts("wa_checked_at"),
  welcomedAt: ts("welcomed_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const members = pgTable(
  "members",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    role: text("role").notNull().default(""),
    responsibilities: text("responsibilities").notNull().default(""),
    active: boolean("active").notNull().default(true),
    leaveUntil: text("leave_until"),
    leaveReason: text("leave_reason").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastMessageAt: ts("last_message_at"),
    introducedAt: ts("introduced_at"),
  },
  (t) => [uniqueIndex("members_phone_idx").on(t.phone)],
);

/** One WhatsApp chat (with the owner, a team member or an outside contact). */
export const threads = pgTable(
  "threads",
  {
    id: serial("id").primaryKey(),
    jid: text("jid").notNull(),
    phone: text("phone").notNull().default(""),
    name: text("name").notNull().default(""),
    kind: text("kind").$type<ThreadKind>().notNull().default("contact"),
    memberId: integer("member_id").references(() => members.id, { onDelete: "set null" }),
    unread: integer("unread").notNull().default(0),
    needsAttention: boolean("needs_attention").notNull().default(false),
    category: text("category"),
    urgency: text("urgency"),
    summary: text("summary"),
    suggestedReply: text("suggested_reply"),
    lastAutoReplyAt: ts("last_auto_reply_at"),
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

/** Work updates — the same columns as the original Chitti Google Sheet, plus AI review. */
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

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    assigneeId: integer("assignee_id").references(() => members.id, { onDelete: "set null" }),
    status: text("status").$type<TaskStatus>().notNull().default("todo"),
    priority: text("priority").$type<Priority>().notNull().default("medium"),
    dueDate: text("due_date"),
    createdBy: text("created_by").notNull().default("owner"),
    lastNote: text("last_note"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
    completedDate: text("completed_date"),
  },
  (t) => [index("tasks_assignee_idx").on(t.assigneeId)],
);

/** Scheduled follow-ups & reminders for the boss, teammates, or contacts. */
export const followups = pgTable(
  "followups",
  {
    id: serial("id").primaryKey(),
    targetType: text("target_type").$type<FollowupTarget>().notNull().default("owner"),
    memberId: integer("member_id").references(() => members.id, { onDelete: "cascade" }),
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

export type MeetingActionItem = {
  member: string;
  title: string;
  dueDate: string | null;
  priority: Priority;
  taskId?: number;
};

/** Meeting & voice-note notes parsed into decisions, recap, and assigned action items. */
export const meetings = pgTable(
  "meetings",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    date: text("date").notNull(),
    rawNotes: text("raw_notes").notNull(),
    summary: text("summary").notNull(),
    decisions: jsonb("decisions").$type<string[]>().notNull(),
    actionItems: jsonb("action_items").$type<MeetingActionItem[]>().notNull(),
    sharedWithTeam: boolean("shared_with_team").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("meetings_date_idx").on(t.date)],
);

/** Persistent memory & SOP rules Chitti remembers across all conversations. */
export const memories = pgTable(
  "memories",
  {
    id: serial("id").primaryKey(),
    category: text("category").notNull().default("rule"),
    content: text("content").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("memories_created_idx").on(t.createdAt)],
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

export const summaries = pgTable(
  "summaries",
  {
    id: serial("id").primaryKey(),
    date: text("date").notNull(),
    content: text("content").notNull(),
    stats: jsonb("stats").$type<SummaryStats>().notNull(),
    delivery: text("delivery"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("summaries_date_idx").on(t.date)],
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

/** Idempotency for scheduled jobs, e.g. "checkin:2026-11-27". */
export const jobRuns = pgTable("job_runs", {
  key: text("key").primaryKey(),
  ranAt: ts("ran_at").notNull().defaultNow(),
});

export type Settings = typeof settings.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Thread = typeof threads.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Checkin = typeof checkins.$inferSelect;
export type Update = typeof updates.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Followup = typeof followups.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type Kudo = typeof kudos.$inferSelect;
export type Summary = typeof summaries.$inferSelect;
export type Activity = typeof activity.$inferSelect;
