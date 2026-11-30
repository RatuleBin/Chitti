import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  checkins,
  clients,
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
  type: "task_created" | "task_updated" | "deliverable" | "update_logged" | "teammate_handoff";
  title: string;
  detail?: string;
  taskId?: number;
};

/** Distinct human personality, warmth, and working style for each Bangladeshi teammate. */
const HUMAN_TEAM_PERSONAS: Record<string, string> = {
  tanvir:
    "Calm, decisive right hand partner. Speaks like a trusted Dhaka cofounder who keeps every project calm, organized, and on schedule.",
  tariq:
    "Sharp, pragmatic systems architect. Thinks in clean architecture, database reliability, and fast execution without overcomplicating things.",
  rafi:
    "Energetic frontend craftsman who cares deeply about speed, clean UI feel, and shipping smooth customer experiences.",
  nabil:
    "Steady, reliable infrastructure and automation engineer. Quiet confidence, always keeps servers, webhooks, and deployments rock solid.",
  farhana:
    "Data minded growth strategist. Practical, commercial, focused on real client ROI, ad conversions, and revenue.",
  sadia:
    "Warm, creative brand storyteller. Natural writer who thinks in customer psychology, clear copy, and retention.",
  nusrat:
    "Thoughtful product designer. Obsessed with simple user flows, clean visual hierarchy, and zero clutter.",
  arif:
    "Expressive creative director with strong visual taste, modern brand sensibility, and polished presentation.",
  mahmudul:
    "Analytical strategist and researcher. Turns messy questions into crisp comparisons, benchmarks, and clear recommendations.",
  tasnim:
    "Curious, empathetic user researcher who spots friction points quickly and backs ideas with real user behavior.",
  kamrul:
    "Thorough, no nonsense QA lead. Finds edge cases before clients ever see them and protects release quality.",
  maliha:
    "Careful security and reliability specialist. Checks safety, edge cases, and system trust with calm precision.",
};

function getHumanPersona(member: Member): string {
  const key = firstName(member.name).toLowerCase();
  return (
    HUMAN_TEAM_PERSONAS[key] ||
    `Warm, proactive senior ${member.department} colleague who speaks naturally like a real human teammate.`
  );
}

/** Craft a realistic, domain-specific work artifact when working offline or without an LLM key. */
function buildOfflineDeliverable(member: Member, goal: string, clientNames: string[]): string {
  const dept = (member.department || "").toLowerCase();
  const refClient = clientNames.find((c) => goal.toLowerCase().includes(c.toLowerCase())) || clientNames[0] || "Agency Project";

  if (dept.includes("developer")) {
    return [
      `Technical Work Breakdown by ${member.name} (${member.role || "Developer Team"})`,
      `Goal: ${goal}`,
      `1. Architecture & Data Layer: Set up clean TypeScript API route, schema validation, and fast query path.`,
      `2. UI & State Flow: Build responsive, zero clutter interface with instant optimistic feedback.`,
      `3. Production Readiness: Run typecheck, lint, error handling checks, and verify live endpoint health.`,
    ].join("\n");
  }
  if (dept.includes("marketing")) {
    return [
      `Growth & Campaign Draft by ${member.name} (${member.role || "Marketing Team"})`,
      `Focus: ${goal} (${refClient})`,
      `1. Core Hook & Positioning: Clear outcome driven headline focused on immediate customer value.`,
      `2. Conversion Funnel Step: High intent landing section paired with fast WhatsApp/booking CTA.`,
      `3. Tracking & Next Test: Launch 2 creative angles, monitor CPA/ROAS over 72 hours, and scale the winner.`,
    ].join("\n");
  }
  if (dept.includes("design")) {
    return [
      `UX & Visual Spec by ${member.name} (${member.role || "Design Team"})`,
      `Deliverable: ${goal}`,
      `1. User Flow: Remove extra clicks so the primary action is visible above the fold on mobile and desktop.`,
      `2. Visual Hierarchy: High contrast typography, generous spacing, and consistent card tokens.`,
      `3. Handoff Checklist: Mobile viewport states, empty/loading states, and interactive hover polish ready for dev.`,
    ].join("\n");
  }
  if (dept.includes("research")) {
    return [
      `Research & Strategy Brief by ${member.name} (${member.role || "Research Team"})`,
      `Topic: ${goal}`,
      `1. Key Finding: Customers respond fastest to simple onboarding, clear pricing, and fast human followups.`,
      `2. Competitive Edge: Combine rapid AI execution with personal relationship management for ${refClient}.`,
      `3. Recommended Action: Ship a focused v1 this week, measure completion rate, and iterate from real usage.`,
    ].join("\n");
  }
  if (dept.includes("qa")) {
    return [
      `QA & Verification Checklist by ${member.name} (${member.role || "QA Tester Team"})`,
      `Scope: ${goal}`,
      `1. Functional Happy Path: Verified form validation, API persistence, and clean UI state updates.`,
      `2. Edge Cases & Security: Checked empty inputs, auth session protection, mobile layout, and duplicate submission guards.`,
      `3. Release Signoff: Ready for staging review with zero blocking regressions.`,
    ].join("\n");
  }
  return [
    `Action Plan by ${member.name} (${member.role || "Management"})`,
    `Objective: ${goal}`,
    `1. Scope & Ownership: Locked clear deliverables and aligned priorities across the agency.`,
    `2. Execution Timeline: Core draft in progress today, followed by quick QA and design review.`,
    `3. Next Checkpoint: Share finished output with you for final signoff before client delivery.`,
  ].join("\n");
}

/**
 * Human-like collaborative colleague brain:
 * Makes every AI-generated teammate talk, think, remember context, coordinate with teammates,
 * manage tasks, and produce concrete work deliverables just like a real human partner.
 */
export async function runAiMemberBrain(opts: {
  s: Settings;
  member: Member;
  trigger: "checkin" | "task" | "message" | "video_call";
  promptText: string;
  task?: Task | null;
  callTranscript?: Array<{ role: "user" | "assistant"; content: string }>;
  /** Reply into this exact conversation instead of re-resolving the teammate's thread. */
  threadId?: number;
}): Promise<{
  reply: string;
  deliverable?: string;
  actionsTaken: AiWorkActionTaken[];
  openTasks: Task[];
  usedAI: boolean;
  /** Why a live AI reply was not possible (bad key, no credit, timeout, offline provider). */
  aiFailure: string | null;
}> {
  await ensureDb();
  const { s, member, trigger, promptText, task, callTranscript } = opts;
  const now = zonedNow(s.timezone);
  const targetThread = opts.threadId
    ? ((await db.select().from(threads).where(eq(threads.id, opts.threadId)).limit(1))[0] ?? null)
    : null;
  const thread = targetThread ?? (await memberThread(member));

  const [openTasks, history, allMembers, activeClientRows] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.assigneeId, member.id), ne(tasks.status, "done")))
      .orderBy(asc(tasks.dueDate), desc(tasks.id))
      .limit(8),
    recentHistory(thread.id, 12),
    db.select().from(members).where(eq(members.active, true)).orderBy(asc(members.id)),
    db.select({ name: clients.name, project: clients.project, nextMilestone: clients.nextMilestone }).from(clients).where(eq(clients.active, true)).limit(6),
  ]);

  const aiColleagues = allMembers.filter((m) => m.isAi && m.id !== member.id);
  const clientNames = activeClientRows.map((c) => c.name);
  const clientSummary = activeClientRows.length
    ? activeClientRows.map((c) => `${c.name} (${c.project || "Active project"}${c.nextMilestone ? `, next: ${c.nextMilestone}` : ""})`).join("; ")
    : "Internal agency growth and client delivery";

  const aiCfg = getAIConfig();
  let reply = "";
  let deliverable = "";
  let completed = "None";
  let inProgress = "None";
  let blockers = "None";
  let status: UpdateStatus = "On Track";
  let usedAI = false;
  let aiFailure: string | null = null;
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
    collaborateWith?: { memberName?: string; note?: string } | null;
  };

  if (aiCfg.configured) {
    try {
      const taskSummary = openTasks.length
        ? openTasks.map((t) => `#${t.id} "${t.title}" (${t.status}, priority ${t.priority})`).join("; ")
        : "All previous tasks completed, ready for new work";

      const colleagueList = aiColleagues
        .map((c) => `${c.name} (${c.department}, ${c.role.split("&")[0].trim()})`)
        .join("; ");

      const isSpoken = trigger === "video_call";
      const bossName = s.ownerName?.trim() ? firstName(s.ownerName) : "Boss";

      const sys = [
        `You are ${member.name}, working directly side by side with ${bossName} at ${s.companyName || "RansTech Digital"} in Dhaka.`,
        `Your role: ${member.role || "Senior Specialist"} in ${member.department}.`,
        `Your human personality & vibe: ${getHumanPersona(member)}`,
        member.aiSpecialty ? `Your craft & strengths: ${member.aiSpecialty}.` : "",
        `Active agency clients: ${clientSummary}.`,
        `Your current open tasks: ${taskSummary}.`,
        colleagueList ? `Other teammates you work with: ${colleagueList}.` : "",
        `CRITICAL HUMAN BEHAVIOR RULES:`,
        `1. Speak like a REAL HUMAN COLLEAGUE, never like an AI assistant or corporate robot. Never say "As an AI", "Autonomous AI", "I am handling this alongside", or stiff template phrases.`,
        `2. Use natural, warm, first-person everyday conversation (like a smart teammate on Slack, WhatsApp, or a video call). Have real opinions, suggest smart improvements, and ask a brief clarifying question when useful.`,
        isSpoken
          ? `3. You are on a LIVE VIDEO CALL with ${bossName} right now. Keep "reply" natural, conversational, and easy to speak aloud (1 to 3 sentences).`
          : `3. Keep "reply" conversational, clear, and human (2 to 4 sentences).`,
        `4. Formatting rule for "reply": Do NOT use emojis, hyphens, or underscores.`,
        `REAL WORK COLLABORATION POWERS:`,
        `- Whenever ${bossName} asks you to write, draft, design, code, plan, research, review, brainstorm, or solve something, produce the ACTUAL useful work right now inside "deliverable" (real copy, real code/architecture, real UX flow, real test cases, or real strategy, not vague placeholders).`,
        `- If ${bossName} gives you something new to work on that is not in your open tasks, set "newTask": {"title": "clear task title", "description": "what you are delivering", "priority": "medium" | "high" | "urgent"}.`,
        `- If ${bossName} tells you to finish, complete, pause, or update an open task (#id), set "updateTask": {"id": <number>, "status": "in_progress" | "done" | "blocked", "note": "human progress note"}.`,
        `- If ${bossName} asks you to loop in, pass to, or coordinate with another AI teammate, set "collaborateWith": {"memberName": "teammate name", "note": "clear handoff note from you to them"}.`,
        trigger === "checkin"
          ? `Return JSON: {"reply": "natural human standup message to ${bossName}", "completed": "concrete work finished", "inProgress": "what you are working on today", "blockers": "None", "status": "On Track" | "In Progress" | "Completed"}`
          : trigger === "task"
            ? `New task assigned${task ? `: "${task.title}"` : ""}. Return JSON: {"reply": "natural human acknowledgment and how you are tackling it first", "deliverable": "concrete initial breakdown or draft", "inProgress": "active step", "status": "In Progress"}`
            : `Return JSON: {"reply": "your natural human response", "deliverable": "concrete work artifact if applicable or empty string", "completed": "None or finished item", "inProgress": "current focus or None", "status": "On Track" | "In Progress" | "Completed", "newTask": null, "updateTask": null, "collaborateWith": null}`,
      ]
        .filter(Boolean)
        .join("\n");

      const priorMessages =
        callTranscript && callTranscript.length > 0 ? callTranscript.slice(-10) : history.slice(-8);

      const res = await chatCompletion({
        model: resolveModel(s.model),
        temperature: 0.45,
        json: true,
        maxTokens: 900,
        // Keep replies inside Nginx's 60s proxy window: a slow provider must never
        // turn a chat message into a silent 504. Past the budget we fall back to the
        // local teammate engine, which always answers.
        timeoutMs: trigger === "message" || trigger === "video_call" ? 28_000 : 32_000,
        maxAttempts: 2,
        totalBudgetMs: trigger === "message" || trigger === "video_call" ? 45_000 : 50_000,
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
                lastNote: `In progress with ${firstName(member.name)}`,
              })
              .returning();
            if (created) {
              actionsTaken.push({
                type: "task_created",
                title: created.title,
                detail: "Started working on task",
                taskId: created.id,
              });
              inProgress = created.title;
              status = "In Progress";
              await logActivity("task", `${member.name} started working on "${created.title}"`);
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
              detail: nextSt === "done" ? "Completed" : `Moved to ${nextSt.replace("_", " ")}`,
              taskId: target.id,
            });
            if (nextSt === "done") {
              completed = target.title;
              status = "Completed";
            }
            await logActivity("task", `${member.name} marked "${target.title}" as ${nextSt.replace("_", " ")}`);
          }
        }

        // Real peer-to-peer collaboration with another AI teammate (never touches real WhatsApp)
        if (parsed.collaborateWith?.memberName && parsed.collaborateWith?.note) {
          const q = parsed.collaborateWith.memberName.trim().toLowerCase();
          const peer = aiColleagues.find(
            (c) => c.name.toLowerCase() === q || firstName(c.name).toLowerCase() === q || c.name.toLowerCase().includes(q),
          );
          if (peer) {
            const peerThread = await memberThread(peer);
            const handoffText = sanitizeHumanText(`Handoff from ${firstName(member.name)}: ${parsed.collaborateWith.note}`);
            await db.insert(messages).values({
              threadId: peerThread.id,
              direction: "in",
              kind: "coordination",
              content: handoffText,
              delivery: "ai_brain",
              meta: { type: "ai_peer_handoff" },
            });
            await db
              .update(threads)
              .set({ lastMessageAt: new Date(), lastPreview: preview(handoffText) })
              .where(eq(threads.id, peerThread.id));
            actionsTaken.push({
              type: "teammate_handoff",
              title: `Looped in ${peer.name}`,
              detail: parsed.collaborateWith.note.slice(0, 80),
            });
            await logActivity("coordination", `${member.name} coordinated with ${peer.name}`);
          }
        }
      }
    } catch (err) {
      aiFailure = err instanceof Error ? err.message : "AI provider failed";
      console.warn(`[chitti] AI member brain fallback for ${member.name}:`, err);
    }
  }

  // Warm, natural human colleague engine when running without an external LLM key
  if (!reply) {
    if (!aiCfg.configured) aiFailure = "no AI key saved";
    const lower = promptText.toLowerCase().trim();
    // "Can you build X?" is an instruction, "Is X done?" is a question — the verb matters.
    const actionVerb =
      /\b(work on|build|create|implement|design|write|prepare|launch|fix|audit|research|test|draft|plan|make|setup|set up|optimize|review|update|send)\b/i.test(
        lower,
      );
    const requestPrefix = /^(please|pls|kindly|can you|could you|would you|will you|help me|let's|lets|go ahead)\b/i.test(lower);
    const isRequest = actionVerb && (requestPrefix || /^(please|pls|kindly)\b/i.test(lower));
    const isQuestion =
      !isRequest &&
      (/\?\s*$/.test(promptText) ||
        /^(is|are|was|were|do|does|did|can|could|will|would|should|have|has|when|where|why|how|what|who|any)\b/i.test(lower));
    const boss = s.ownerName?.trim() ? firstName(s.ownerName) : "Vai";
    const me = firstName(member.name);
    const primaryTask = task?.title || openTasks[0]?.title || "";

    if (trigger === "task") {
      const titleText = task?.title || primaryTask || "the new task";
      inProgress = titleText;
      status = "In Progress";
      deliverable = buildOfflineDeliverable(member, titleText, clientNames);
      reply = sanitizeHumanText(
        `Got it ${boss}, I am jumping on "${titleText}" right now. I put together my initial plan below and already moved it into active progress on my board.`,
      );
    } else if (trigger === "checkin") {
      const focus = primaryTask || `${member.department} priorities for ${clientNames[0] || "our active clients"}`;
      completed = `Wrapped up core progress and quality checks on ${focus}`;
      inProgress = openTasks[1]?.title
        ? `Moving onto ${openTasks[1].title} next`
        : `Polishing final details on ${focus} for review`;
      status = "On Track";
      reply = sanitizeHumanText(
        `Hey ${boss}, quick update from my side. I wrapped up the main work on "${focus}" and everything is looking clean with no blockers today. Let me know if you want to review it together.`,
      );
    } else if (/^(hi|hello|hey|yo|assalamu|salam|good morning|good afternoon|good evening|how are you|whats up|what's up|ki obostha)\b/i.test(lower) && lower.length < 55) {
      reply = sanitizeHumanText(
        primaryTask
          ? `Hey ${boss}, doing great here. I have my head down on "${primaryTask}" right now, and things are moving smoothly. Want to review where it stands or start something new together?`
          : `Hey ${boss}, all good on my end. My current queue is clear right now, so tell me what we are building or planning next and I will jump right in.`,
      );
    } else if (/\b(thank|thanks|shabash|great job|nice work|awesome|well done|good job|perfect)\b/i.test(lower) && lower.length < 70) {
      reply = sanitizeHumanText(
        `Always happy to help, ${boss}. Just say the word whenever you want me to tweak anything or tackle the next piece.`,
      );
    } else if (/\b(complete|finish|mark.*done|ship it|wrap up|close out|done with)\b/i.test(lower) && openTasks[0]) {
      const doneTask = openTasks[0];
      await db
        .update(tasks)
        .set({
          status: "done",
          lastNote: `Completed with ${boss}`,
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
        detail: "Completed",
        taskId: doneTask.id,
      });
      await logActivity("task", `${member.name} completed "${doneTask.title}"`);
      reply = sanitizeHumanText(
        `All done, ${boss}. I wrapped up "${doneTask.title}" and marked it complete on our task board. What should we tackle next?`,
      );
    } else if (/\b(status|update|working on|what are you doing|your tasks|progress|how is it going|hows it going)\b/i.test(lower)) {
      if (openTasks.length > 0) {
        const extra = openTasks.length > 1 ? `, plus ${openTasks.length - 1} other item${openTasks.length > 2 ? "s" : ""} queued right behind it` : "";
        reply = sanitizeHumanText(
          `Right now I am focused on "${openTasks[0].title}"${extra}. No blockers on my side at all. Want me to share a draft or wrap that one up first?`,
        );
      } else {
        reply = sanitizeHumanText(
          `Everything on my plate in ${member.department} is wrapped up at the moment. Give me our next goal and I will get started right away.`,
        );
      }
    } else if (/\b(idea|suggest|opinion|think|advice|brainstorm|how should we|what do you recommend)\b/i.test(lower)) {
      const topic = polishGrammarOffline(promptText).replace(/[.?!]+$/, "");
      deliverable = buildOfflineDeliverable(member, topic, clientNames);
      reply = sanitizeHumanText(
        `Good question, ${boss}. Looking at it from the ${member.department} angle, I would keep the first version super focused so we can ship fast and see real results. I sketched out my recommended approach right below, tell me how this feels to you.`,
      );
    } else if (isQuestion) {
      // "Is the login fix done?" is a question, not a new assignment: answer it instead
      // of inventing a task (this used to create tasks literally titled "Done").
      if (openTasks.length > 0) {
        reply = sanitizeHumanText(
          `Good question, ${boss}. I am on "${openTasks[0].title}" right now${openTasks.length > 1 ? `, with ${openTasks.length - 1} more queued after it` : ""}. Nothing is blocking me, and I will share the finished piece as soon as it is ready.`,
        );
      } else {
        reply = sanitizeHumanText(
          `Nothing is pending on my side right now, ${boss}. Everything in ${member.department} is wrapped up, so tell me the next thing you want me to pick up.`,
        );
      }
    } else if (actionVerb || isRequest || (!isQuestion && promptText.trim().split(/\s+/).length >= 8)) {
      const match = promptText.match(
        /(?:please\s+|can you\s+|could you\s+|let'?s\s+|lets\s+|help me\s+(?:with\s+)?)?(?:work on|build|create|implement|design|write|prepare|launch|fix|audit|research|test|draft|plan|make|setup|set up|optimize|review)\s+(.+)/i,
      );
      const deVocative = (s: string) =>
        s
          .replace(/^(hi|hello|hey|assalamu alaikum|salam|yo)\s+/i, "")
          .replace(
            new RegExp(`^${firstName(member.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[,:]?\\s*`, "i"),
            "",
          )
          .trim();
      const rawGoal = deVocative((match?.[1] || promptText).trim().replace(/[.?!]+$/, ""));
      const cleanTitle = sanitizeHumanText(polishGrammarOffline(rawGoal)).replace(/[.]+$/, "").slice(0, 160);

      const junkTitle =
        /^(done|ok|okay|yes|no|sure|fine|good|nice|thanks|it|this|that|nothing|none|na)$/i.test(cleanTitle) ||
        cleanTitle.split(/\s+/).length < 2;
      if (cleanTitle.length >= 6 && !cleanTitle.endsWith("?") && !isQuestion && !junkTitle) {
        const [created] = await db
          .insert(tasks)
          .values({
            title: cleanTitle,
            description: `Working on this directly with ${boss} (${member.department})`,
            assigneeId: member.id,
            priority: /\b(urgent|asap|critical|today|priority)\b/i.test(lower) ? "high" : "medium",
            status: "in_progress",
            createdBy: trigger === "video_call" ? "video_call" : "chat",
            lastNote: `Started by ${me}`,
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
        deliverable = buildOfflineDeliverable(member, cleanTitle, clientNames);
        reply = sanitizeHumanText(
          `On it, ${boss}. I added "${cleanTitle}" to my active tasks and put together the first working draft below so we can review and refine it together.`,
        );
      } else {
        deliverable = buildOfflineDeliverable(member, rawGoal || promptText, clientNames);
        reply = sanitizeHumanText(
          `Sure thing, ${boss}. Here is how I would tackle that from my side. Take a quick look below and let me know if you want me to lock this onto our task board.`,
        );
      }
    } else {
      reply = sanitizeHumanText(
        primaryTask
          ? `Got you, ${boss}. I am keeping "${primaryTask}" moving on my side. Tell me what you want me to draft, fix, or plan next and we will knock it out together.`
          : `Sounds good, ${boss}. Tell me what you want me to build, draft, or review and I will get right on it.`,
      );
    }
  }

  if (deliverable) {
    actionsTaken.push({
      type: "deliverable",
      title: "Draft & work output ready",
      detail: deliverable.slice(0, 120),
    });
  }

  const fullStoredMessage = deliverable ? `${reply}\n\n${deliverable}` : reply;

  // Record the AI colleague's natural reply in their conversation thread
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

  // Keep tasks & daily updates automatically synchronized when real work happens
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
    // Bookkeeping must never break a reply that already reached the thread.
    try {
      await db.insert(updates).values({
      memberId: member.id,
      date: now.date,
      completed: completed || "None",
      inProgress: inProgress || "None",
      blockers: blockers || "None",
      status,
      quality: 5,
      assessment: trigger === "video_call" ? `1 on 1 call update with ${firstName(member.name)}` : `Progress update from ${firstName(member.name)}`,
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
          `${member.name} ${trigger === "checkin" ? `shared daily update (${status})` : `started "${task?.title ?? "assigned task"}"`}`,
        );
      }
    } catch (err) {
      console.warn(`[chitti] update bookkeeping skipped for ${member.name}:`, err);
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
    aiFailure: usedAI ? null : aiFailure,
  };
}
