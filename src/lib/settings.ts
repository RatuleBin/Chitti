import { cache } from "react";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { settings, type Settings } from "@/db/schema";
import { ensureInitialWorkspaceSeed } from "./bootstrap-seed";
import { DEFAULT_CHECKIN, INBOX_MODES, MANAGER_STYLES, PREVIOUS_CHECKIN, SHIPPED_DEFAULT_CHECKIN } from "./constants";
import { setRuntimeEvolutionConfig } from "./evolution";
import { normalizePhone } from "./phone";
import { isValidTimezone, parseHHMM, parseWorkdays } from "./time";

const LEGACY_CHECKIN =
  "Good morning {name}, hope your day is off to a good start. Could you share a quick update on what you wrapped up yesterday, what you are focusing on today, and whether anything is holding you back?";

export const DEFAULT_SETTINGS = {
  assistantName: "Chitti",
  ownerName: "Ratul Bin",
  ownerPhone: "",
  companyName: "RansTech Digital",
  context:
    "RansTech Digital is a digital agency based in Dhaka. Ratul Bin leads the team, and Chitti helps him keep the team, clients and tasks in order.",
  timezone: "Asia/Dhaka",
  workdays: "0,1,2,3,4",
  // The daily rhythm: ask at 7pm Dhaka time, nudge whoever is quiet, wrap up for the owner.
  checkinTime: "19:00",
  reminderTime: "20:30",
  summaryTime: "21:30",
  checkinEnabled: true,
  reminderEnabled: true,
  autoProgress: true,
  checkinEveryday: true,
  publicUrl: "",
  summaryEnabled: true,
  summaryEveryday: true,
  checkinMessage: DEFAULT_CHECKIN,
  managerStyle: "balanced",
  allowCoordination: false,
  inboxMode: "smart",
  alertUrgent: true,
  whatsappMode: "dedicated",
  autoIntroduce: false,
  chatNotifyTeam: true,
  gmailEmail: "ratulebinafsar@gmail.com",
  gmailAppPassword: "",
  gmailAutoSync: false,
  evolutionUrl: "",
  evolutionApiKey: "",
  evolutionInstance: "chitti",
  adminPassword: "64325319",
  cacheAutoClean: true,
  cacheKeepDays: 30,
  cacheAutoIntervalSec: 5,
};

function syncRuntimeCreds(row: Settings) {
  setRuntimeEvolutionConfig({
    url: row.evolutionUrl,
    apiKey: row.evolutionApiKey,
    instance: row.evolutionInstance,
  });
}

let initPromise: Promise<Settings> | null = null;

/**
 * Read once per request: a page and the helpers it calls ask for the settings several times,
 * and `cache()` makes them share one read. Outside a request (the scheduler) it simply reads.
 */
export const getSettings = cache(async (): Promise<Settings> => {
  await ensureDb();
  await ensureInitialWorkspaceSeed();
  const [row] = await db.select().from(settings).where(eq(settings.id, 1)).limit(1);
  if (row) {
    const patch: Partial<typeof settings.$inferInsert> = {};
    if (!row.ownerName.trim()) patch.ownerName = DEFAULT_SETTINGS.ownerName;
    if (!row.companyName.trim() || row.companyName === "My Team") patch.companyName = DEFAULT_SETTINGS.companyName;
    if (!row.context.trim()) patch.context = DEFAULT_SETTINGS.context;
    // A workspace still on the shipped update request gets the clearer layout; an edited one is left alone.
    if (row.checkinMessage === PREVIOUS_CHECKIN || row.checkinMessage === SHIPPED_DEFAULT_CHECKIN)
      patch.checkinMessage = DEFAULT_CHECKIN;
    if (!row.gmailEmail.trim()) patch.gmailEmail = DEFAULT_SETTINGS.gmailEmail;
    // Only fill in a password when the column is genuinely missing (an old row), never
    // overwrite a blank one the owner saved on purpose.
    if (row.adminPassword == null) patch.adminPassword = DEFAULT_SETTINGS.adminPassword;
    // One-time move to the evening rhythm: only touches a workspace still sitting on the
    // shipped morning defaults, so a schedule the owner chose is never overwritten.
    const onMorningDefaults =
      row.checkinTime === "10:00" && row.reminderTime === "13:00" && !row.checkinEnabled && !row.reminderEnabled;
    if (onMorningDefaults) {
      patch.checkinTime = DEFAULT_SETTINGS.checkinTime;
      patch.reminderTime = DEFAULT_SETTINGS.reminderTime;
      // The wrap-up used to be at 19:00, the same minute check-ins now go out. Move it after.
      if (row.summaryTime === "19:00") patch.summaryTime = DEFAULT_SETTINGS.summaryTime;
      patch.checkinEnabled = true;
      patch.reminderEnabled = true;
      if (row.checkinMessage === LEGACY_CHECKIN) patch.checkinMessage = DEFAULT_CHECKIN;
    }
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
});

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
    ["gmailEmail", 140],
    ["gmailAppPassword", 140],
    ["evolutionUrl", 240],
    ["evolutionApiKey", 300],
    ["evolutionInstance", 80],
    ["publicUrl", 240],
    ["adminPassword", 120],
  ];
  for (const [key, max] of textFields) {
    const v = input[key];
    if (typeof v !== "string") continue;
    const clean = v.trim().slice(0, max);
    // A blank password field means "leave it alone"; "off" is how the owner disables login.
    if (key === "adminPassword" && !clean) continue;
    (patch as Record<string, unknown>)[key] = clean;
  }
  if (patch.assistantName === "") patch.assistantName = "Chitti";
  if (patch.checkinMessage === "") patch.checkinMessage = DEFAULT_CHECKIN;
  if (patch.evolutionInstance === "") patch.evolutionInstance = "chitti";
  if (typeof patch.publicUrl === "string" && patch.publicUrl) patch.publicUrl = patch.publicUrl.replace(/\/+$/, "");

  if (typeof input.timezone === "string" && isValidTimezone(input.timezone.trim())) {
    patch.timezone = input.timezone.trim();
  }
  if (typeof input.ownerPhone === "string") {
    patch.ownerPhone = normalizePhone(input.ownerPhone, patch.timezone ?? current.timezone).slice(0, 16);
  }
  if (typeof input.workdays === "string") {
    const days = Array.from(new Set(parseWorkdays(input.workdays))).sort((a, b) => a - b);
    // A typo or "uncheck everything" must never switch the daily rhythm off by surprise.
    if (days.length > 0) patch.workdays = days.join(",");
  }
  for (const key of ["checkinTime", "reminderTime", "summaryTime"] as const) {
    const v = input[key];
    if (typeof v === "string" && parseHHMM(v) !== null) patch[key] = v.trim().padStart(5, "0");
  }
  // Chitti always runs on its own WhatsApp number; the dashboard never borrows the owner's.
  patch.whatsappMode = "dedicated";
  for (const key of [
    "checkinEnabled",
    "autoProgress",
    "checkinEveryday",
    "reminderEnabled",
    "summaryEnabled",
    "summaryEveryday",
    "allowCoordination",
    "alertUrgent",
    "autoIntroduce",
    "memberAutoReply",
    "chatNotifyTeam",
    "gmailAutoSync",
    "cacheAutoClean",
  ] as const) {
    const v = input[key];
    if (typeof v === "boolean") patch[key] = v;
  }
  if (typeof input.cacheKeepDays === "number" && Number.isFinite(input.cacheKeepDays)) {
    patch.cacheKeepDays = Math.min(365, Math.max(1, Math.round(input.cacheKeepDays)));
  }
  if (typeof input.cacheAutoIntervalSec === "number" && Number.isFinite(input.cacheAutoIntervalSec)) {
    patch.cacheAutoIntervalSec = Math.min(86_400, Math.max(5, Math.round(input.cacheAutoIntervalSec)));
  }
  if (typeof input.managerStyle === "string" && input.managerStyle in MANAGER_STYLES) {
    patch.managerStyle = input.managerStyle;
  }
  if (typeof input.inboxMode === "string" && input.inboxMode in INBOX_MODES) patch.inboxMode = input.inboxMode;

  const [row] = await db.update(settings).set(patch).where(eq(settings.id, 1)).returning();
  syncRuntimeCreds(row);
  return row;
}
