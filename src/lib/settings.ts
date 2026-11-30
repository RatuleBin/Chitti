import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { settings, type Settings } from "@/db/schema";
import { normalizeApiKey, setRuntimeAiKey } from "./ai";
import { ensureInitialWorkspaceSeed } from "./bootstrap-seed";
import { DEFAULT_CHECKIN, DEFAULT_MODEL, INBOX_MODES, MANAGER_STYLES } from "./constants";
import { setRuntimeEvolutionConfig } from "./evolution";
import { normalizePhone } from "./phone";
import { isValidTimezone, parseHHMM, parseWorkdays } from "./time";

const LEGACY_MODELS = new Set([
  "deepseek/deepseek-v4.1-flash",
  "google/gemini-3.8-flash",
  "anthropic/claude-haiku-5.5",
  "qwen/qwen3.8-flash",
  "deepseek/deepseek-v4-pro",
]);

export const DEFAULT_SETTINGS = {
  assistantName: "Chitti",
  ownerName: "Ratul Bin",
  ownerPhone: "",
  companyName: "RansTech Digital",
  context:
    "Chitti is the Founder of RansTech Digital, an elite Bangladeshi AI native agency based in Dhaka. Managing Director Tanvir Rahman (15 years AI experience) coordinates five specialized 15 year Bangladeshi AI departments: Developer Team (Tariq Mahmud, Rafi Ahmed, Nabil Chowdhury), Marketing Team (Farhana Islam, Sadia Akter), Design Team (Nusrat Jahan, Arif Hossain), Research Team (Mahmudul Hasan, Tasnim Sultana), and QA Tester Team (Kamrul Islam, Maliha Rahman).",
  timezone: "Asia/Dhaka",
  workdays: "0,1,2,3,4",
  checkinTime: "10:00",
  reminderTime: "13:00",
  summaryTime: "19:00",
  checkinEnabled: false,
  reminderEnabled: false,
  summaryEnabled: true,
  summaryEveryday: true,
  checkinMessage: DEFAULT_CHECKIN,
  managerStyle: "balanced",
  allowCoordination: false,
  inboxMode: "smart",
  alertUrgent: true,
  model: DEFAULT_MODEL,
  temperature: 0.3,
  whatsappMode: "dedicated",
  autoIntroduce: false,
  gmailEmail: "ratulebinafsar@gmail.com",
  gmailAppPassword: "",
  gmailAutoSync: false,
  superBrainMode: true,
  aiApiKey: "",
  evolutionUrl: "",
  evolutionApiKey: "",
  evolutionInstance: "chitti",
  adminPassword: "64325319",
};

function syncRuntimeCreds(row: Settings) {
  setRuntimeAiKey(row.aiApiKey);
  setRuntimeEvolutionConfig({
    url: row.evolutionUrl,
    apiKey: row.evolutionApiKey,
    instance: row.evolutionInstance,
  });
}

let initPromise: Promise<Settings> | null = null;

export async function getSettings(): Promise<Settings> {
  await ensureDb();
  await ensureInitialWorkspaceSeed();
  const [row] = await db.select().from(settings).where(eq(settings.id, 1)).limit(1);
  if (row) {
    const patch: Partial<typeof settings.$inferInsert> = {};
    if (LEGACY_MODELS.has(row.model)) patch.model = DEFAULT_MODEL;
    if (!row.ownerName.trim()) patch.ownerName = DEFAULT_SETTINGS.ownerName;
    if (!row.companyName.trim() || row.companyName === "My Team") patch.companyName = DEFAULT_SETTINGS.companyName;
    if (!row.context.trim()) patch.context = DEFAULT_SETTINGS.context;
    if (!row.gmailEmail.trim()) patch.gmailEmail = DEFAULT_SETTINGS.gmailEmail;
    if (!row.adminPassword?.trim()) patch.adminPassword = DEFAULT_SETTINGS.adminPassword;
    if (Object.keys(patch).length > 0) {
      const [upgraded] = await db
        .update(settings)
        .set(patch)
        .where(eq(settings.id, 1))
        .returning();
      const finalRow = upgraded ?? row;
      syncRuntimeCreds(finalRow);
      return finalRow;
    }
    syncRuntimeCreds(row);
    return row;
  }
  if (!initPromise) {
    initPromise = (async () => {
      await db
        .insert(settings)
        .values({ id: 1, ...DEFAULT_SETTINGS })
        .onConflictDoNothing();
      const [created] = await db.select().from(settings).where(eq(settings.id, 1)).limit(1);
      if (created) syncRuntimeCreds(created);
      return created;
    })().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

/** How Chitti refers to the boss when talking to the team. */
export const ownerLabel = (s: Settings) => s.ownerName.trim() || "your manager";

export async function updateSettings(input: Record<string, unknown>): Promise<Settings> {
  const current = await getSettings();
  const patch: Partial<typeof settings.$inferInsert> = { updatedAt: new Date() };

  const textFields: Array<[keyof typeof DEFAULT_SETTINGS, number]> = [
    ["assistantName", 40],
    ["ownerName", 80],
    ["companyName", 120],
    ["context", 8000],
    ["checkinMessage", 1000],
    ["model", 120],
    ["gmailEmail", 140],
    ["gmailAppPassword", 140],
    ["aiApiKey", 300],
    ["evolutionUrl", 240],
    ["evolutionApiKey", 300],
    ["evolutionInstance", 80],
    ["adminPassword", 120],
  ];
  for (const [key, max] of textFields) {
    const v = input[key];
    if (typeof v === "string") {
      // Keys are pasted from docs/chats: strip quotes, "Bearer ", and stray whitespace
      // so the Authorization header is always usable.
      const cleaned = key === "aiApiKey" ? normalizeApiKey(v) : v.trim();
      (patch as Record<string, unknown>)[key] = cleaned.slice(0, max);
    }
  }
  if (patch.assistantName === "") patch.assistantName = "Chitti";
  if (patch.model === "") patch.model = DEFAULT_MODEL;
  if (patch.checkinMessage === "") patch.checkinMessage = DEFAULT_CHECKIN;
  if (patch.evolutionInstance === "") patch.evolutionInstance = "chitti";

  if (typeof input.timezone === "string" && isValidTimezone(input.timezone.trim())) {
    patch.timezone = input.timezone.trim();
  }
  if (typeof input.ownerPhone === "string") {
    patch.ownerPhone = normalizePhone(input.ownerPhone, patch.timezone ?? current.timezone).slice(0, 16);
  }
  if (typeof input.workdays === "string") {
    patch.workdays = Array.from(new Set(parseWorkdays(input.workdays)))
      .sort()
      .join(",");
  }
  for (const key of ["checkinTime", "reminderTime", "summaryTime"] as const) {
    const v = input[key];
    if (typeof v === "string" && parseHHMM(v) !== null) patch[key] = v.trim().padStart(5, "0");
  }
  if (input.whatsappMode === "dedicated" || input.whatsappMode === "personal") patch.whatsappMode = input.whatsappMode;
  for (const key of [
    "checkinEnabled",
    "reminderEnabled",
    "summaryEnabled",
    "summaryEveryday",
    "allowCoordination",
    "alertUrgent",
    "autoIntroduce",
    "gmailAutoSync",
    "superBrainMode",
  ] as const) {
    const v = input[key];
    if (typeof v === "boolean") patch[key] = v;
  }
  if (typeof input.managerStyle === "string" && input.managerStyle in MANAGER_STYLES) {
    patch.managerStyle = input.managerStyle;
  }
  if (typeof input.inboxMode === "string" && input.inboxMode in INBOX_MODES) patch.inboxMode = input.inboxMode;
  if (input.temperature !== undefined && input.temperature !== null && input.temperature !== "") {
    const t = Number(input.temperature);
    if (Number.isFinite(t)) patch.temperature = Math.min(1.5, Math.max(0, t));
  }

  const [row] = await db.update(settings).set(patch).where(eq(settings.id, 1)).returning();
  syncRuntimeCreds(row);
  return row;
}
