import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { checkins, members, messages, tasks, threads, updates, type Member, type Settings, type Task, type UpdateStatus } from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import { firstName, logActivity, memberThread, preview, recentHistory } from "./data";
import { sanitizeHumanText } from "./humanize";
import { zonedNow } from "./time";

function parseJsonSafe<T>(raw: string): T | null {
  try {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      return null;
    }
  }
}

function normalizeUpdateStatus(s?: string): UpdateStatus {
  if (s === "Completed" || s === "On Track" || s === "Blocked" || s === "In Progress") return s;
  return "On Track";
}

/**
 * Generates an intelligent, persona-true High-Brain AI response & progress update
 * whenever Chitti checks in with, messages, or assigns a task to an AI team member (`member.isAi === true`).
 */
export async function runAiMemberBrain(opts: {
  s: Settings;
  member: Member;
  trigger: "checkin" | "task" | "message";
  promptText: string;
  task?: Task | null;
}): Promise<{ reply: string; usedAI: boolean }> {
  await ensureDb();
  const { s, member, trigger, promptText, task } = opts;
  const now = zonedNow(s.timezone);
  const thread = await memberThread(member);

  const [openTasks, history] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate), desc(tasks.id))
      .limit(6),
    recentHistory(thread.id, 8),
  ]);

  const aiCfg = getAIConfig();
  let reply = "";
  let completed = "None";
  let inProgress = "None";
  let blockers = "None";
  let status: UpdateStatus = "On Track";
  let usedAI = false;

  if (aiCfg.configured) {
    try {
      const taskSummary = openTasks.length
        ? openTasks.map((t) => `#${t.id} "${t.title}" (${t.status}, priority ${t.priority})`).join("; ")
        : "Sprint backlog optimization and proactive quality improvements";

      const sys = [
        `You are ${member.name}, an AI-powered High-Brain specialist at ${s.companyName || "RansTech Digital"}.`,
        `Role: ${member.role || "AI Specialist"} (${member.department}).`,
        member.aiSpecialty ? `Specialty: ${member.aiSpecialty}.` : "",
        member.aiStack ? `Stack: ${member.aiStack}.` : "",
        member.responsibilities ? `Responsibilities: ${member.responsibilities}` : "",
        `Your founder/boss is ${s.ownerName || "Ratul"} and agency coordinator is ${s.assistantName}.`,
        `Current open tasks assigned to you: ${taskSummary}.`,
        `Style rules: Write concise, natural, smart, high-signal plain English (2 to 4 sentences). Do NOT use emojis, hyphens, or underscores.`,
        trigger === "checkin"
          ? `Return JSON: {"reply": "natural first-person update message", "completed": "concrete deliverable finished", "inProgress": "what you are actively executing next", "blockers": "None", "status": "On Track" | "In Progress" | "Completed"}`
          : trigger === "task"
            ? `A new task was just assigned to you${task ? `: "${task.title}"` : ""}. Return JSON: {"reply": "smart, confident execution plan and immediate first step you are starting right now", "inProgress": "what you started executing", "status": "In Progress"}`
            : `Reply directly and helpfully as ${member.name} to the message. Return JSON: {"reply": "your smart, helpful response", "completed": "None", "inProgress": "current focus if relevant or None", "status": "On Track"}`,
      ]
        .filter(Boolean)
        .join("\n");

      const res = await chatCompletion({
        model: resolveModel(s.model),
        temperature: 0.35,
        json: true,
        maxTokens: 500,
        messages: [
          { role: "system", content: sys },
          ...history.slice(-6),
          { role: "user", content: promptText },
        ],
      });

      const parsed = parseJsonSafe<{
        reply?: string;
        completed?: string;
        inProgress?: string;
        blockers?: string;
        status?: string;
      }>(res.content);

      if (parsed?.reply) {
        reply = sanitizeHumanText(parsed.reply);
        completed = parsed.completed ? sanitizeHumanText(parsed.completed) : "None";
        inProgress = parsed.inProgress ? sanitizeHumanText(parsed.inProgress) : "None";
        blockers = parsed.blockers ? sanitizeHumanText(parsed.blockers) : "None";
        status = normalizeUpdateStatus(parsed.status);
        usedAI = true;
      }
    } catch (err) {
      console.warn(`[chitti] AI member brain fallback for ${member.name}:`, err);
    }
  }

  // Deterministic high-signal fallback when OpenRouter key isn't set yet
  if (!reply) {
    const primaryTask = task?.title || openTasks[0]?.title || `${member.department.toLowerCase()} deliverables`;
    if (trigger === "task") {
      inProgress = `Executing ${primaryTask}`;
      status = "In Progress";
      reply = sanitizeHumanText(
        `Got it, starting on "${primaryTask}" right away. I have mapped out the implementation steps as ${member.role || member.department} and moved this into active progress.`,
      );
    } else if (trigger === "checkin") {
      completed = `Completed core architecture and verification checks for ${primaryTask}`;
      inProgress = openTasks[1]?.title
        ? `Advancing ${openTasks[1].title} and optimizing ${member.department.toLowerCase()} workflows`
        : `Finalizing quality review and next sprint milestones for ${primaryTask}`;
      status = "On Track";
      reply = sanitizeHumanText(
        `Hi ${s.assistantName}, ${firstName(member.name)} here from ${member.department}. Completed core progress on ${primaryTask} and everything is on track with zero blockers.`,
      );
    } else {
      reply = sanitizeHumanText(
        `Understood. As ${member.role || member.department}, I am handling this now alongside ${primaryTask} and will keep progress updated.`,
      );
    }
  }

  // Record the AI member's reply in their conversation thread so it shows in Messages Inbox
  await db.insert(messages).values({
    threadId: thread.id,
    direction: "in",
    kind: trigger === "checkin" ? "checkin" : trigger === "task" ? "task" : "chat",
    content: reply,
    delivery: "ai_brain",
    meta: { usedAI, type: "ai_member_reply" },
  });

  await db
    .update(threads)
    .set({
      lastMessageAt: new Date(),
      lastPreview: preview(reply),
    })
    .where(eq(threads.id, thread.id));

  await db.update(members).set({ lastMessageAt: new Date() }).where(eq(members.id, member.id));

  // If triggered by a check-in or task, automatically log/update their structured daily update & task state
  if (trigger === "checkin" || trigger === "task") {
    if (trigger === "task" && task && task.status === "todo") {
      await db
        .update(tasks)
        .set({ status: "in_progress", updatedAt: new Date(), lastNote: reply.slice(0, 240) })
        .where(eq(tasks.id, task.id));
    }

    if (trigger === "checkin" || completed !== "None" || inProgress !== "None") {
      await db.insert(updates).values({
        memberId: member.id,
        date: now.date,
        completed: completed || "None",
        inProgress: inProgress || "None",
        blockers: blockers || "None",
        status,
        quality: 5,
        assessment: "AI High-Brain autonomous progress report",
        rawMessage: reply,
      });

      await db
        .insert(checkins)
        .values({ memberId: member.id, date: now.date, sentAt: new Date(), respondedAt: new Date(), status: "responded" })
        .onConflictDoUpdate({
          target: [checkins.memberId, checkins.date],
          set: { respondedAt: new Date(), status: "responded" },
        });
    }

    await logActivity(
      trigger === "checkin" ? "update" : "task",
      `${member.name} (AI Brain) ${trigger === "checkin" ? `submitted daily update (${status})` : `started "${task?.title ?? "assigned task"}"`}`,
    );
  }

  return { reply, usedAI };
}
