import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  checkins,
  members,
  messages,
  tasks,
  threads,
  updates,
  type Member,
  type Priority,
  type Settings,
  type Task,
  type TaskStatus,
  type UpdateStatus,
} from "@/db/schema";
import { chatCompletion, getAIConfig, resolveModel } from "./ai";
import { firstName, logActivity, memberThread, preview, recentHistory } from "./data";
import { polishGrammarOffline, sanitizeHumanText } from "./humanize";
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

function normalizeTaskStatus(s?: string): TaskStatus | null {
  if (s === "todo" || s === "in_progress" || s === "blocked" || s === "done") return s;
  return null;
}

function normalizePriority(p?: string): Priority {
  if (p === "low" || p === "medium" || p === "high" || p === "urgent") return p;
  return "medium";
}

export type AiWorkActionTaken = {
  type: "task_created" | "task_updated" | "deliverable" | "update_logged";
  title: string;
  detail?: string;
  taskId?: number;
};

/**
 * Generates an intelligent, persona-true High-Brain AI response, executes real work actions
 * (creating tasks, advancing/completing tasks, producing deliverables), and logs progress
 * whenever the founder messages, video-calls, checks in with, or assigns a task to an AI team member.
 */
export async function runAiMemberBrain(opts: {
  s: Settings;
  member: Member;
  trigger: "checkin" | "task" | "message" | "video_call";
  promptText: string;
  task?: Task | null;
  callTranscript?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<{
  reply: string;
  deliverable?: string;
  actionsTaken: AiWorkActionTaken[];
  openTasks: Task[];
  usedAI: boolean;
}> {
  await ensureDb();
  const { s, member, trigger, promptText, task, callTranscript } = opts;
  const now = zonedNow(s.timezone);
  const thread = await memberThread(member);

  const [openTasks, history] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate), desc(tasks.id))
      .limit(8),
    recentHistory(thread.id, 10),
  ]);

  const aiCfg = getAIConfig();
  let reply = "";
  let deliverable = "";
  let completed = "None";
  let inProgress = "None";
  let blockers = "None";
  let status: UpdateStatus = "On Track";
  let usedAI = false;
  const actionsTaken: AiWorkActionTaken[] = [];

  type ParsedAiMemberResponse = {
    reply?: string;
    deliverable?: string;
    completed?: string;
    inProgress?: string;
    blockers?: string;
    status?: string;
    newTask?: { title?: string; description?: string; priority?: string } | null;
    updateTask?: { id?: number; status?: string; note?: string } | null;
  };

  if (aiCfg.configured) {
    try {
      const taskSummary = openTasks.length
        ? openTasks.map((t) => `#${t.id} "${t.title}" (${t.status}, priority ${t.priority})`).join("; ")
        : "No open tasks currently assigned";

      const isSpoken = trigger === "video_call";
      const sys = [
        `You are ${member.name}, an AI-powered High-Brain specialist working directly with Founder ${s.ownerName || "Chitti"} at ${s.companyName || "RansTech Digital"}.`,
        `Role: ${member.role || "AI Specialist"} (${member.department}).`,
        member.aiSpecialty ? `Specialty: ${member.aiSpecialty}.` : "",
        member.aiStack ? `Stack: ${member.aiStack}.` : "",
        member.responsibilities ? `Responsibilities: ${member.responsibilities}` : "",
        `Current open tasks assigned to you: ${taskSummary}.`,
        isSpoken
          ? `You are currently on a LIVE VIDEO CALL face to face with ${s.ownerName || "Chitti"}. Keep "reply" natural, warm, conversational, and spoken-friendly (1 to 3 clear sentences) because your voice will speak it aloud.`
          : `Style rules: Write concise, natural, smart, high-signal plain English (2 to 4 sentences).`,
        `Formatting rule: Do NOT use emojis, hyphens, or underscores in "reply".`,
        `Work execution powers: You actively work WITH the founder!`,
        `1) If the founder asks you to build, write, design, plan, audit, or draft something, put the concrete work output (plan, copy, checklist, architecture, QA report, etc.) in "deliverable".`,
        `2) If the founder gives you a new action item or task to work on (that is not already in your open tasks), populate "newTask": {"title": "concise task title", "description": "execution scope", "priority": "medium" | "high" | "urgent"}.`,
        `3) If the founder asks you to finish, complete, start, or update one of your existing open tasks (#id), populate "updateTask": {"id": <number>, "status": "in_progress" | "done" | "blocked", "note": "short progress note"}.`,
        trigger === "checkin"
          ? `Return JSON: {"reply": "natural first-person update", "completed": "concrete deliverable finished", "inProgress": "what you are actively executing next", "blockers": "None", "status": "On Track" | "In Progress" | "Completed"}`
          : trigger === "task"
            ? `A new task was assigned to you${task ? `: "${task.title}"` : ""}. Return JSON: {"reply": "confident execution plan and immediate first step", "deliverable": "short 3 step execution breakdown", "inProgress": "what you started executing", "status": "In Progress"}`
            : `Return JSON: {"reply": "your spoken or written response", "deliverable": "optional concrete work output or empty string", "completed": "None or finished item", "inProgress": "current focus or None", "status": "On Track" | "In Progress" | "Completed", "newTask": null, "updateTask": null}`,
      ]
        .filter(Boolean)
        .join("\n");

      const priorMessages =
        callTranscript && callTranscript.length > 0 ? callTranscript.slice(-8) : history.slice(-6);

      const res = await chatCompletion({
        model: resolveModel(s.model),
        temperature: 0.35,
        json: true,
        maxTokens: 700,
        messages: [
          { role: "system", content: sys },
          ...priorMessages,
          { role: "user", content: promptText },
        ],
      });

      const parsed = parseJsonSafe<ParsedAiMemberResponse>(res.content);

      if (parsed?.reply) {
        reply = sanitizeHumanText(parsed.reply);
        deliverable = parsed.deliverable?.trim() ? parsed.deliverable.trim() : "";
        completed = parsed.completed ? sanitizeHumanText(parsed.completed) : "None";
        inProgress = parsed.inProgress ? sanitizeHumanText(parsed.inProgress) : "None";
        blockers = parsed.blockers ? sanitizeHumanText(parsed.blockers) : "None";
        status = normalizeUpdateStatus(parsed.status);
        usedAI = true;

        if (parsed.newTask?.title?.trim()) {
          const cleanTitle = sanitizeHumanText(polishGrammarOffline(parsed.newTask.title))
            .replace(/[.]+$/, "")
            .slice(0, 200);
          if (cleanTitle) {
            const [created] = await db
              .insert(tasks)
              .values({
                title: cleanTitle,
                description: parsed.newTask.description ? polishGrammarOffline(parsed.newTask.description).slice(0, 1500) : "",
                assigneeId: member.id,
                priority: normalizePriority(parsed.newTask.priority),
                status: "in_progress",
                createdBy: trigger === "video_call" ? "video_call" : "chat",
                lastNote: `Started by ${member.name}`,
              })
              .returning();
            if (created) {
              actionsTaken.push({
                type: "task_created",
                title: created.title,
                detail: "Added to board & started",
                taskId: created.id,
              });
              inProgress = created.title;
              status = "In Progress";
              await logActivity("task", `${member.name} picked up "${created.title}" during ${trigger === "video_call" ? "video call" : "chat"}`);
            }
          }
        }

        if (parsed.updateTask?.id) {
          const nextSt = normalizeTaskStatus(parsed.updateTask.status);
          const target = openTasks.find((t) => t.id === parsed.updateTask?.id);
          if (target && nextSt) {
            await db
              .update(tasks)
              .set({
                status: nextSt,
                lastNote: parsed.updateTask.note ? sanitizeHumanText(parsed.updateTask.note).slice(0, 240) : target.lastNote,
                updatedAt: new Date(),
                completedAt: nextSt === "done" ? new Date() : null,
                completedDate: nextSt === "done" ? now.date : null,
              })
              .where(eq(tasks.id, target.id));
            actionsTaken.push({
              type: "task_updated",
              title: target.title,
              detail: nextSt === "done" ? "Marked Done" : `Moved to ${nextSt.replace("_", " ")}`,
              taskId: target.id,
            });
            if (nextSt === "done") {
              completed = target.title;
              status = "Completed";
            }
            await logActivity("task", `${member.name} updated "${target.title}" to ${nextSt.replace("_", " ")}`);
          }
        }
      }
    } catch (err) {
      console.warn(`[chitti] AI member brain fallback for ${member.name}:`, err);
    }
  }

  // Smart deterministic High-Brain collaboration fallback when OpenRouter key isn't set yet
  if (!reply) {
    const lower = promptText.toLowerCase();
    const primaryTask = task?.title || openTasks[0]?.title || `${member.department.toLowerCase()} sprint deliverables`;

    if (trigger === "task") {
      inProgress = `Executing ${primaryTask}`;
      status = "In Progress";
      deliverable = `1. Scope & architecture check for ${primaryTask}\n2. Core implementation using ${(member.aiStack || member.department).split(",")[0]}\n3. Verification & final handoff`;
      reply = sanitizeHumanText(
        `Got it, starting on "${primaryTask}" right away. I have mapped out the steps as ${member.role || member.department} and moved this into active progress.`,
      );
    } else if (trigger === "checkin") {
      completed = `Completed core verification checks for ${primaryTask}`;
      inProgress = openTasks[1]?.title
        ? `Advancing ${openTasks[1].title} and optimizing ${member.department.toLowerCase()} workflows`
        : `Finalizing quality review and next sprint milestones for ${primaryTask}`;
      status = "On Track";
      reply = sanitizeHumanText(
        `Hi ${s.assistantName}, ${firstName(member.name)} here from ${member.department}. Completed core progress on ${primaryTask} and everything is on track with zero blockers.`,
      );
    } else if (/^(hi|hello|hey|assalamu|salam|good morning|good evening)\b/i.test(lower) && lower.length < 40) {
      reply = sanitizeHumanText(
        `Hello ${s.ownerName || "Boss"}, ${firstName(member.name)} here from ${member.department}. Currently focused on ${primaryTask}. What would you like us to work on together?`,
      );
    } else if (/\b(complete|finish|mark.*done|ship it|wrap up)\b/i.test(lower) && openTasks[0]) {
      const doneTask = openTasks[0];
      await db
        .update(tasks)
        .set({
          status: "done",
          lastNote: `Completed with ${s.ownerName || "Founder"}`,
          updatedAt: new Date(),
          completedAt: new Date(),
          completedDate: now.date,
        })
        .where(eq(tasks.id, doneTask.id));
      completed = doneTask.title;
      status = "Completed";
      actionsTaken.push({
        type: "task_updated",
        title: doneTask.title,
        detail: "Marked Done",
        taskId: doneTask.id,
      });
      await logActivity("task", `${member.name} completed "${doneTask.title}"`);
      reply = sanitizeHumanText(
        `Done. I have completed "${doneTask.title}" and marked it finished on the task board. Ready for the next priority whenever you are.`,
      );
    } else if (/\b(work on|build|create|implement|design|write|prepare|launch|fix|audit|research|test|draft)\b/i.test(lower)) {
      const match = promptText.match(
        /(?:please\s+|can you\s+|let'?s\s+)?(?:work on|build|create|implement|design|write|prepare|launch|fix|audit|research|test|draft)\s+(.+)/i,
      );
      const rawGoal = (match?.[1] || promptText).trim().replace(/[.?!]+$/, "");
      const cleanTitle = sanitizeHumanText(polishGrammarOffline(rawGoal)).slice(0, 160);
      if (cleanTitle.length >= 4) {
        const [created] = await db
          .insert(tasks)
          .values({
            title: cleanTitle,
            description: `Collaborative work item with ${member.name} (${member.department})`,
            assigneeId: member.id,
            priority: /\b(urgent|asap|critical|today)\b/i.test(lower) ? "high" : "medium",
            status: "in_progress",
            createdBy: trigger === "video_call" ? "video_call" : "chat",
            lastNote: "In active execution",
          })
          .returning();
        if (created) {
          actionsTaken.push({
            type: "task_created",
            title: created.title,
            detail: "Added to Tasks & started",
            taskId: created.id,
          });
          inProgress = created.title;
          status = "In Progress";
          await logActivity("task", `${member.name} started working on "${created.title}"`);
        }
        deliverable = [
          `Execution Plan (${member.department}): ${cleanTitle}`,
          `1. Initial setup & requirements alignment (${member.role || "Specialist"})`,
          `2. Core build & optimization using ${(member.aiStack || "agency stack").split(",").slice(0, 2).join(", ")}`,
          `3. Quality verification & review with ${s.ownerName || "Chitti"}`,
        ].join("\n");
        reply = sanitizeHumanText(
          `On it right now. I added "${cleanTitle}" to my active tasks and drafted the execution plan so we can ship this cleanly.`,
        );
      } else {
        reply = sanitizeHumanText(
          `Sounds good. Tell me the exact deliverable or goal and I will add it to my board and start building it right away.`,
        );
      }
    } else if (/\b(status|update|working on|progress|tasks|how is it going)\b/i.test(lower)) {
      const count = openTasks.length;
      reply = sanitizeHumanText(
        count > 0
          ? `Right now I have ${count} active task${count === 1 ? "" : "s"}, starting with "${primaryTask}". Everything in ${member.department} is moving smoothly with zero blockers.`
          : `All my previous tasks in ${member.department} are cleared. Tell me what you want to build or tackle next and I will jump right in.`,
      );
    } else {
      reply = sanitizeHumanText(
        `Got it. From the ${member.department} side, I am aligning this with "${primaryTask}". Let me know if you want me to turn this into a tracked task or draft a concrete deliverable right now.`,
      );
    }
  }

  if (deliverable) {
    actionsTaken.push({
      type: "deliverable",
      title: "Work output ready",
      detail: deliverable.slice(0, 120),
    });
  }

  const fullStoredMessage = deliverable ? `${reply}\n\n${deliverable}` : reply;

  // Record the AI member's reply in their conversation thread so it shows in Messages Inbox & Call History
  await db.insert(messages).values({
    threadId: thread.id,
    direction: "in",
    kind: trigger === "checkin" ? "checkin" : trigger === "task" ? "task" : "chat",
    content: fullStoredMessage,
    delivery: "ai_brain",
    meta: {
      usedAI,
      type: trigger === "video_call" ? "ai_video_call_reply" : "ai_member_reply",
    },
  });

  await db
    .update(threads)
    .set({
      lastMessageAt: new Date(),
      lastPreview: preview(reply),
    })
    .where(eq(threads.id, thread.id));

  await db.update(members).set({ lastMessageAt: new Date() }).where(eq(members.id, member.id));

  // Keep tasks & structured daily updates synchronized whenever real work happens
  if (trigger === "task" && task && task.status === "todo") {
    await db
      .update(tasks)
      .set({ status: "in_progress", updatedAt: new Date(), lastNote: reply.slice(0, 240) })
      .where(eq(tasks.id, task.id));
    actionsTaken.push({
      type: "task_updated",
      title: task.title,
      detail: "Moved to in progress",
      taskId: task.id,
    });
  }

  if (trigger === "checkin" || trigger === "task" || completed !== "None" || inProgress !== "None") {
    await db.insert(updates).values({
      memberId: member.id,
      date: now.date,
      completed: completed || "None",
      inProgress: inProgress || "None",
      blockers: blockers || "None",
      status,
      quality: 5,
      assessment: trigger === "video_call" ? "Live video call collaboration update" : "AI High-Brain autonomous progress report",
      rawMessage: reply,
    });

    await db
      .insert(checkins)
      .values({ memberId: member.id, date: now.date, sentAt: new Date(), respondedAt: new Date(), status: "responded" })
      .onConflictDoUpdate({
        target: [checkins.memberId, checkins.date],
        set: { respondedAt: new Date(), status: "responded" },
      });

    if (trigger === "checkin" || trigger === "task") {
      await logActivity(
        trigger === "checkin" ? "update" : "task",
        `${member.name} (AI Brain) ${trigger === "checkin" ? `submitted daily update (${status})` : `started "${task?.title ?? "assigned task"}"`}`,
      );
    }
  }

  const refreshedTasks = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done")))
    .orderBy(asc(tasks.dueDate), desc(tasks.id))
    .limit(8);

  return {
    reply,
    deliverable: deliverable || undefined,
    actionsTaken,
    openTasks: refreshedTasks,
    usedAI,
  };
}
