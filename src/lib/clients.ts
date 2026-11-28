import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  clients,
  members,
  tasks,
  type Client,
  type ClientInvoiceStatus,
  type ClientStatus,
  type Settings,
} from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import { clientThread, firstName, logActivity, sendToClient } from "./data";
import { polishGrammarOffline, polishHumanMessage, sanitizeHumanText } from "./humanize";
import { normalizePhone, phoneError } from "./phone";
import { ownerLabel } from "./settings";
import { formatDay, zonedNow } from "./time";

export const CLIENT_STATUSES: readonly ClientStatus[] = [
  "lead",
  "onboarding",
  "active",
  "retainer",
  "completed",
  "paused",
] as const;

export const CLIENT_INVOICE_STATUSES: readonly ClientInvoiceStatus[] = [
  "none",
  "draft",
  "pending",
  "paid",
  "overdue",
] as const;

export type ClientWithTasks = Client & {
  openTasks: {
    id: number;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    assigneeName: string | null;
  }[];
  completedTasksCount: number;
};

export async function listClientsWithDetails(): Promise<ClientWithTasks[]> {
  await ensureDb();
  const [allClients, allTasks] = await Promise.all([
    db.select().from(clients).orderBy(desc(clients.active), asc(clients.name)),
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        clientId: tasks.clientId,
        assigneeName: members.name,
      })
      .from(tasks)
      .leftJoin(members, eq(members.id, tasks.assigneeId))
      .orderBy(asc(tasks.dueDate), asc(tasks.id)),
  ]);

  return allClients.map((c) => {
    const cTasks = allTasks.filter((t) => t.clientId === c.id);
    const open = cTasks
      .filter((t) => t.status !== "done")
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        assigneeName: t.assigneeName,
      }));
    const completedTasksCount = cTasks.filter((t) => t.status === "done").length;
    return { ...c, openTasks: open, completedTasksCount };
  });
}

export function resolveClientByName(query: string, list: Client[]): Client | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    list.find((c) => c.name.toLowerCase() === q) ??
    list.find((c) => c.company.toLowerCase() === q && Boolean(c.company)) ??
    list.find((c) => firstName(c.name).toLowerCase() === q) ??
    list.find(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.project && c.project.toLowerCase().includes(q)),
    ) ??
    null
  );
}

export function validateClientInput(
  body: Record<string, unknown>,
  partial = false,
  timezone = "Asia/Dhaka",
): { data: Partial<typeof clients.$inferInsert> } | { error: string } {
  const out: Partial<typeof clients.$inferInsert> = {};

  if (body.name !== undefined || !partial) {
    const nm = typeof body.name === "string" ? sanitizeHumanText(body.name).trim() : "";
    if (!nm) return { error: "Client name is required" };
    out.name = nm.slice(0, 100);
  }
  if (typeof body.company === "string") out.company = sanitizeHumanText(body.company).slice(0, 120);
  if (typeof body.phone === "string") {
    const raw = body.phone.trim();
    if (!raw) {
      out.phone = "";
    } else {
      const p = normalizePhone(raw, timezone);
      const err = phoneError(p);
      if (err) return { error: err };
      out.phone = p;
    }
  }
  if (typeof body.email === "string") out.email = body.email.trim().slice(0, 140);
  if (typeof body.project === "string") out.project = polishGrammarOffline(body.project).replace(/[.]+$/, "").slice(0, 240);
  if (typeof body.status === "string" && (CLIENT_STATUSES as readonly string[]).includes(body.status)) {
    out.status = body.status as ClientStatus;
  }
  if (typeof body.retainerAmount === "string") out.retainerAmount = sanitizeHumanText(body.retainerAmount).slice(0, 80);
  if (typeof body.invoiceAmount === "string") out.invoiceAmount = sanitizeHumanText(body.invoiceAmount).slice(0, 80);
  if (typeof body.invoiceStatus === "string" && (CLIENT_INVOICE_STATUSES as readonly string[]).includes(body.invoiceStatus)) {
    out.invoiceStatus = body.invoiceStatus as ClientInvoiceStatus;
  }
  if (body.invoiceDueDate !== undefined) {
    const d = typeof body.invoiceDueDate === "string" ? body.invoiceDueDate.trim() : "";
    out.invoiceDueDate = d ? sanitizeHumanText(d).slice(0, 40) : null;
  }
  if (typeof body.nextMilestone === "string") {
    out.nextMilestone = polishGrammarOffline(body.nextMilestone).replace(/[.]+$/, "").slice(0, 240);
  }
  if (typeof body.notes === "string") out.notes = polishGrammarOffline(body.notes).slice(0, 2000);
  if (typeof body.autoReply === "boolean") out.autoReply = body.autoReply;
  if (typeof body.active === "boolean") out.active = body.active;

  return { data: out };
}

export async function getClientsBrainContext(): Promise<{
  clients: ClientWithTasks[];
  promptBlock: string;
  humanSummary: string;
}> {
  const list = await listClientsWithDetails();
  const active = list.filter((c) => c.active);
  if (!active.length) {
    return {
      clients: list,
      promptBlock: "(no active clients saved yet)",
      humanSummary: "No clients are saved yet. You can add clients in the Clients hub or tell me to add a client right here.",
    };
  }

  const lines = active.map((c) => {
    const bits: string[] = [
      `[CL${c.id}] ${c.name}${c.company ? ` (${c.company})` : ""}`,
      `status: ${c.status}`,
    ];
    if (c.phone) bits.push(`phone: +${c.phone}`);
    if (c.email) bits.push(`email: ${c.email}`);
    if (c.project) bits.push(`project: ${c.project}`);
    if (c.nextMilestone) bits.push(`next milestone: ${c.nextMilestone}`);
    if (c.retainerAmount) bits.push(`retainer: ${c.retainerAmount}`);
    if (c.invoiceStatus !== "none") {
      bits.push(
        `invoice: ${c.invoiceStatus}${c.invoiceAmount ? ` (${c.invoiceAmount})` : ""}${
          c.invoiceDueDate ? ` due ${c.invoiceDueDate}` : ""
        }`,
      );
    }
    if (c.openTasks.length) {
      bits.push(`open deliverables: ${c.openTasks.map((t) => `${t.title} (${t.status})`).join("; ")}`);
    }
    return bits.join(" | ");
  });

  const overdueClients = active.filter((c) => c.invoiceStatus === "overdue" || c.invoiceStatus === "pending");
  const summarySentences = active.slice(0, 8).map((c) => {
    const companyPart = c.company ? ` from ${c.company}` : "";
    const projectPart = c.project ? ` on ${c.project}` : "";
    const invPart =
      c.invoiceStatus === "overdue"
        ? `, with an overdue invoice${c.invoiceAmount ? ` of ${c.invoiceAmount}` : ""}`
        : c.invoiceStatus === "pending"
          ? `, with a pending invoice${c.invoiceAmount ? ` of ${c.invoiceAmount}` : ""}`
          : "";
    const taskPart = c.openTasks.length ? ` (${c.openTasks.length} active deliverable${c.openTasks.length === 1 ? "" : "s"})` : "";
    return `${c.name}${companyPart} (${c.status})${projectPart}${taskPart}${invPart}.`;
  });

  const humanSummary = sanitizeHumanText(
    `I am currently managing ${active.length} active client${active.length === 1 ? "" : "s"} alongside you${
      overdueClients.length ? `, including ${overdueClients.length} with open or overdue billing` : ""
    }. ${summarySentences.join(" ")}`,
  );

  return {
    clients: list,
    promptBlock: lines.join("\n"),
    humanSummary,
  };
}

function clientAddressee(client: Client): string {
  const raw = client.name.trim();
  if (!raw) return "there";
  if (client.company && raw.toLowerCase() === client.company.toLowerCase()) return `${raw} team`;
  if (/\b(brand|studio|agency|group|company|labs|beauty|practice|digital|media|store|shop|tech)\b/i.test(raw)) {
    return `${raw} team`;
  }
  return firstName(raw);
}

function formatDueText(due: string | null | undefined): string {
  if (!due) return "";
  const trimmed = due.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return formatDay(trimmed);
  return trimmed;
}

/**
 * Generates and sends a warm, executive-grade progress update to a client,
 * just as the owner would write it, pulling live task progress & milestones.
 */
export async function composeAndSendClientUpdate(
  s: Settings,
  client: Client,
  customNote?: string,
  sendNow = true,
): Promise<{ text: string; delivered: boolean }> {
  await ensureDb();
  const [openTasks, doneTasks] = await Promise.all([
    db.select().from(tasks).where(and(eq(tasks.clientId, client.id), ne(tasks.status, "done"))).orderBy(asc(tasks.id)),
    db.select().from(tasks).where(and(eq(tasks.clientId, client.id), eq(tasks.status, "done"))).orderBy(desc(tasks.id)).limit(5),
  ]);

  const owner = ownerLabel(s);
  const clientFirst = clientAddressee(client);
  const cleanedCustom = customNote?.trim() ? polishGrammarOffline(customNote) : "";

  let text = "";
  if (getAIConfig().configured) {
    try {
      const res = await chatCompletion({
        model: resolveModel(s.model),
        temperature: 0.25,
        maxTokens: 500,
        messages: [
          {
            role: "system",
            content: `You are ${s.assistantName}, executive partner working right alongside ${owner}${
              s.companyName ? ` at ${s.companyName}` : ""
            }. Write a warm, reassuring, executive quality client progress message to ${client.name}${
              client.company ? ` (${client.company})` : ""
            } as if ${owner}'s trusted partner is giving a thoughtful personal update.
STRICT RULES:
1. Sound completely human, confident, warm, and clear.
2. NEVER use emojis, hyphens (-), underscores (_), dashes, asterisks (*), or bullet characters. Write in smooth natural sentences.
3. Return ONLY the message text.`,
          },
          {
            role: "user",
            content: `Client: ${client.name}${client.company ? ` (${client.company})` : ""}
Project: ${client.project || "ongoing engagement"}
Next milestone: ${client.nextMilestone || "steady progress"}
Completed items: ${doneTasks.map((t) => t.title).join(", ") || "initial groundwork"}
In progress items: ${openTasks.map((t) => `${t.title} (${t.status})`).join(", ") || "active execution"}
${cleanedCustom ? `Specific note from ${owner}: ${cleanedCustom}` : ""}`,
          },
        ],
      });
      text = sanitizeHumanText(res.content.replace(/^["“']+|["”']+$/g, "").trim());
    } catch {
      // fall through to offline composer
    }
  }

  if (!text) {
    const parts: string[] = [
      `Hi ${clientFirst}, hope your week is going well. Quick update from ${owner} and me${
        client.project ? ` on ${client.project}` : ""
      }.`,
    ];
    if (cleanedCustom) {
      parts.push(cleanedCustom);
    } else {
      if (doneTasks.length) {
        parts.push(`We have wrapped up ${doneTasks.map((t) => t.title).join(", ")}.`);
      }
      if (openTasks.length) {
        parts.push(`Right now our team is actively moving forward on ${openTasks.slice(0, 3).map((t) => t.title).join(", ")}.`);
      }
      if (client.nextMilestone) {
        parts.push(`Our next key milestone is ${client.nextMilestone}.`);
      }
    }
    parts.push("Let us know anytime if you have questions or feedback.");
    text = sanitizeHumanText(parts.join(" "));
  }

  if (sendNow) {
    await sendToClient(client, text, "client_update", { polished: true });
    await logActivity("client", `Sent project progress update to client ${client.name}${client.company ? ` (${client.company})` : ""}`);
  }
  return { text, delivered: sendNow };
}

/**
 * Generates and sends a polite, relationship-preserving invoice / payment reminder to a client.
 */
export async function sendClientPaymentNudge(
  s: Settings,
  client: Client,
  customNote?: string,
): Promise<{ text: string }> {
  await ensureDb();
  const owner = ownerLabel(s);
  const clientFirst = clientAddressee(client);
  const today = zonedNow(s.timezone).date;
  const dueFormatted = formatDueText(client.invoiceDueDate);

  const baseDraft = customNote?.trim()
    ? customNote.trim()
    : `Hi ${clientFirst}, hope everything is going smoothly on your side. Just sharing a gentle check in from ${owner} and me regarding the ${
        client.invoiceStatus === "overdue" ? "open" : "upcoming"
      } invoice${client.invoiceAmount ? ` of ${client.invoiceAmount}` : ""}${
        client.project ? ` for ${client.project}` : ""
      }${dueFormatted ? `, scheduled for ${dueFormatted}` : ""}. Please let us know if you need a fresh copy of the invoice or anything else from our end.`;

  const polished = await polishHumanMessage(s, baseDraft, {
    recipientName: client.name,
    recipientRole: "client",
  });

  await sendToClient(client, polished.text, "payment_reminder", { polished: true });
  await logActivity(
    "client",
    `Sent polite invoice followup to ${client.name}${client.invoiceAmount ? ` (${client.invoiceAmount})` : ""} on ${formatDay(today)}`,
  );
  return { text: polished.text };
}

export async function ensureClientThread(client: Client) {
  return clientThread(client);
}
