# Chitti — your 24/7 AI Team Manager on WhatsApp

Chitti started as an n8n workflow ([RatuleBin/Chitti](https://github.com/RatuleBin/Chitti)) that logged WhatsApp status updates
(Evolution API → OpenRouter → Google Sheets). It is now a full AI manager that works for you around the clock.

## Two ways to run it

**Option A — Chitti has its own WhatsApp number** (recommended)
```
Your team  ⇄  Chitti 🤖 (its own number)  ⇄  You (your personal number)
```
The team chats with Chitti; you message it from your own number to give orders, and it sends your daily summary and urgent alerts there.

**Option B — Chitti runs on your own number**
```
Your team + your contacts  →  your WhatsApp  ⇄  Chitti 🤖 (linked as your second device)
```
No extra SIM. Chitti reads incoming chats, replies to basic messages as you, and takes your commands in the WhatsApp **"Message yourself"** chat
(*"status"*, *"who hasn't updated?"*, *"tell everyone: …"*, *"assign Rafi the login bug by Friday"*, *"add Sumi 01712345678 as marketing"*,
*"message 8801555000333: …"*, *"summary"*, and forwarded messages). Your personal number and team numbers accept local formats like `01712345678`
and convert them to `+880…` automatically.

> With Option B, Chitti can see and send as you. Don't use that number for private chats, and consider Settings → *People outside your team* → **Log only**
> so it never replies on your behalf.

Switch either way in **Settings → WhatsApp**, and the **WhatsApp setup** wizard adapts to the option you pick (QR code or pairing code, webhook, team intro).

| What a good manager does | What Chitti does |
| --- | --- |
| Asks the team for updates | Messages every active member each workday morning (with their last plan and due tasks) |
| Follows up | Reminds anyone who hasn't replied; marks missed check-ins |
| Checks the work | Parses updates into **Completed / In progress / Blockers / Status**, rates quality 1–5, asks follow-ups, writes a private review for you |
| Coordinates | When someone is blocked by a teammate, Chitti messages that teammate to unblock them |
| Tracks tasks | Assign tasks (dashboard or WhatsApp), notifies people, detects completion, flags overdue work |
| Sends messages for you | "message 8801XXXXXXXXX: …" — Chitti texts anyone from its number; forward it any message and it handles it |
| Reports to you | Daily WhatsApp summary: highlights, blockers, missing updates, overdue tasks, outside messages, "Chitti's take" |

## Setup (≈10 minutes)

1. **Environment variables**

   | Variable | Description |
   | --- | --- |
   | `DATABASE_URL` | PostgreSQL connection |
   | `OPENROUTER_API_KEY` | AI brain (default `deepseek/deepseek-v4.1-flash`; change in Settings). Without it Chitti runs in rule-based offline mode |
   | `EVOLUTION_API_URL` | Your Evolution API server, e.g. `https://evo.example.com` |
   | `EVOLUTION_API_KEY` | Evolution API **global** API key |
   | `EVOLUTION_INSTANCE` | Instance name for Chitti's number (default `chitti`) |
   | `WEBHOOK_SECRET` | Optional — added to the webhook URL automatically |
   | `ADMIN_PASSWORD` | Recommended — protects the dashboard |
   | `CRON_SECRET` | Optional — protects `/api/cron/tick` |

2. Open **WhatsApp setup** in the dashboard and follow the steps:
   1. Pick Option A (own number) or Option B (your number). For A: get a spare SIM/phone for Chitti (WhatsApp Business app recommended).
   2. Evolution API connection is checked automatically.
   3. **Scan the QR code** (or use a pairing code) with Chitti's phone → *Linked devices → Link a device*. The instance is created for you.
   4. **Set up the webhook** in one click (events `MESSAGES_UPSERT`, `CONNECTION_UPDATE`).
   5. Enter **your personal number** and send yourself the welcome message.
   6. **Introduce Chitti to your team** — paste the invite (with a wa.me link) in your team group, or let Chitti message everyone.
3. Set your timezone, workdays and check-in / reminder / summary times in **Settings**.

## 24/7 reliability

- A scheduler starts with the server and runs every minute in your timezone; jobs are idempotent (`job_runs` table).
- Chitti's WhatsApp link is verified every 5 minutes and on every `CONNECTION_UPDATE` event; disconnects show a red banner on the dashboard.
- The first message anyone receives from Chitti's new number always includes a short introduction.
- On serverless hosting, call `GET /api/cron/tick` every few minutes from any cron service.

## Repository layout

```
src/app/          dashboard pages + API routes (webhook, actions, members, tasks, threads…)
src/lib/          the manager: brain.ts (prompts), manager.ts (flow), evolution.ts (WhatsApp), scheduler.ts
src/db/           Drizzle schema (settings, members, threads, messages, updates, tasks, summaries, …)
n8n/              the original n8n workflow this replaces, kept for reference
```

## Deploying

Any Node 20+ host with PostgreSQL:

```bash
npm ci
npx drizzle-kit push          # create tables once
npm run build && npm start
```

Required env: `DATABASE_URL`, plus `OPENROUTER_API_KEY` (AI) and `EVOLUTION_API_*` (WhatsApp).
The scheduler runs inside the Node process, so keep it alive (`pm2`, Docker, systemd) or call
`GET /api/cron/tick` every few minutes from an external cron. Set `ADMIN_PASSWORD` — the dashboard can
message your team. `.env` is git-ignored; copy `.env.example` and fill it in.

## Try it without WhatsApp

**Talk to Chitti**: chat as yourself (real commands) or simulate a team member / outside contact in a sandbox. "Try with a demo team"
on the Team page creates sample members with placeholder numbers that are never messaged.

## Development

```bash
npm install
npx drizzle-kit push
npm run dev
```
