import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients } from "@/db/schema";
import {
  composeAndSendClientUpdate,
  ensureClientThread,
  listClientsWithDetails,
  sendClientPaymentNudge,
  validateClientInput,
} from "@/lib/clients";
import { isDelivered, isRealIsoDate, logActivity, sendToClient } from "@/lib/data";
import { polishHumanMessage } from "@/lib/humanize";
import { createTask } from "@/lib/manager";
import { publicBaseUrl } from "@/lib/url";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const list = await listClientsWithDetails();
  return NextResponse.json({ clients: list });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const s = await getSettings();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "create";
  const KNOWN_CLIENT_ACTIONS = [
    "create",
    "demo",
    "send_update",
    "payment_reminder",
    "message",
    "add_deliverable",
  ];
  if (
    typeof body.action === "string" &&
    !KNOWN_CLIENT_ACTIONS.includes(action)
  ) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  if (action === "demo") {
    const samples = [
      {
        name: "Black Star Beauty",
        company: "Black Star Beauty Brand",
        phone: "10000000004",
        email: "",
        project: "Website Concept & Luxury Brand Storefront",
        status: "active" as const,
        retainerAmount: "$850/mo",
        invoiceAmount: "$850 USD",
        invoiceStatus: "pending" as const,
        invoiceDueDate: "2026-12-05",
        nextMilestone:
          "Homepage visual concept approval and mobile checkout polish",
        notes: "Share weekly progress updates every Thursday afternoon.",
        autoReply: true,
        active: true,
      },
      {
        name: "Transforming Practice",
        company: "Transforming Practice Brand",
        phone: "10000000005",
        email: "",
        project: "Brand Website Redesign & Booking Funnel",
        status: "retainer" as const,
        retainerAmount: "$600/mo",
        invoiceAmount: "$600 USD",
        invoiceStatus: "paid" as const,
        invoiceDueDate: null,
        nextMilestone: "Interactive consultation booking calendar launch",
        notes: "Prefers concise, outcome focused WhatsApp updates.",
        autoReply: true,
        active: true,
      },
    ];
    for (const sample of samples) {
      const [created] = await db.insert(clients).values(sample).returning();
      await ensureClientThread(created);
    }
    await logActivity(
      "client",
      "Loaded sample client accounts for Chitti Client Partner",
    );
    return NextResponse.json(
      { clients: await listClientsWithDetails() },
      { status: 201 },
    );
  }

  if (
    action === "send_update" ||
    action === "payment_reminder" ||
    action === "message" ||
    action === "add_deliverable"
  ) {
    const clientId = Number(body.clientId);
    const [client] =
      Number.isInteger(clientId) && clientId > 0
        ? await db
            .select()
            .from(clients)
            .where(eq(clients.id, clientId))
            .limit(1)
        : [];
    if (!client)
      return NextResponse.json({ error: "Client not found" }, { status: 404 });

    if (action === "send_update") {
      const note = typeof body.note === "string" ? body.note : "";
      const res = await composeAndSendClientUpdate(s, client, note, true);
      return NextResponse.json({
        ok: true,
        text: res.text,
        delivered: res.delivered,
        error: res.delivered ? undefined : "WhatsApp is not connected, so nothing was sent.",
        clients: await listClientsWithDetails(),
      });
    }

    if (action === "payment_reminder") {
      const note = typeof body.note === "string" ? body.note : "";
      const res = await sendClientPaymentNudge(s, client, note);
      return NextResponse.json({
        ok: true,
        text: res.text,
        delivered: res.delivered,
        error: res.delivered ? undefined : "WhatsApp is not connected, so nothing was sent.",
        clients: await listClientsWithDetails(),
      });
    }

    if (action === "message") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text)
        return NextResponse.json(
          { error: "Message cannot be empty" },
          { status: 400 },
        );
      const polished = await polishHumanMessage(s, text, {
        recipientName: client.name,
        recipientRole: "client",
        addSenderContext: true,
      });
      const message = await sendToClient(client, polished.text, "relay", {
        originalDraft: polished.changed ? text : undefined,
        polished: polished.changed,
      });
      const delivered = isDelivered(message.delivery);
      await logActivity(
        "client",
        delivered
          ? `Sent polished message to client ${client.name}`
          : `Could not deliver a message to client ${client.name}: ${message.meta?.deliveryError ?? "WhatsApp is not connected"}`,
      );
      return NextResponse.json({
        ok: true,
        text: polished.text,
        delivered,
        error: delivered ? undefined : "WhatsApp is not connected, so nothing was sent.",
        clients: await listClientsWithDetails(),
      });
    }

    if (action === "add_deliverable") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title)
        return NextResponse.json(
          { error: "Deliverable title is required" },
          { status: 400 },
        );
      const assigneeId = Number(body.assigneeId);
      const dueDate =
        typeof body.dueDate === "string" && isRealIsoDate(body.dueDate.trim())
          ? body.dueDate.trim()
          : null;
      const priority =
        body.priority === "low" ||
        body.priority === "medium" ||
        body.priority === "high" ||
        body.priority === "urgent"
          ? body.priority
          : "high";
      const task = await createTask(
        s,
        {
          title,
          description: `Client deliverable for ${client.name}${client.company ? ` (${client.company})` : ""}`,
          assigneeId:
            Number.isInteger(assigneeId) && assigneeId > 0 ? assigneeId : null,
          clientId: client.id,
          dueDate,
          priority,
          createdBy: "owner",
        },
        true,
        publicBaseUrl(req.headers),
      );
      return NextResponse.json(
        { ok: true, task, clients: await listClientsWithDetails() },
        { status: 201 },
      );
    }
  }

  const v = validateClientInput(body, false, s.timezone);
  if ("error" in v)
    return NextResponse.json({ error: v.error }, { status: 400 });

  const [created] = await db
    .insert(clients)
    .values({
      name: v.data.name ?? "",
      company: v.data.company ?? "",
      phone: v.data.phone ?? "",
      email: v.data.email ?? "",
      project: v.data.project ?? "",
      status: v.data.status ?? "active",
      retainerAmount: v.data.retainerAmount ?? "",
      invoiceAmount: v.data.invoiceAmount ?? "",
      invoiceStatus: v.data.invoiceStatus ?? "none",
      invoiceDueDate: v.data.invoiceDueDate ?? null,
      nextMilestone: v.data.nextMilestone ?? "",
      notes: v.data.notes ?? "",
      autoReply: v.data.autoReply ?? true,
      active: v.data.active ?? true,
    })
    .returning();

  await ensureClientThread(created);
  await logActivity(
    "client",
    `Added client ${created.name}${created.company ? ` (${created.company})` : ""}`,
  );
  return NextResponse.json(
    { client: created, clients: await listClientsWithDetails() },
    { status: 201 },
  );
}
