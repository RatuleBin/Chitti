# Chitti — your team manager on WhatsApp

Chitti started as an n8n workflow ([RatuleBin/Chitti](https://github.com/RatuleBin/Chitti)) that logged WhatsApp status updates
(Evolution API → Google Sheets). It is now a self-hosted manager for real people: your team, your clients and their tasks.
No AI models, no API keys — everything runs from the database and WhatsApp.

## Two ways to run it

**Option A — Chitti has its own WhatsApp number** (recommended)
```
Your team  ⇄  Chitti 🤖 (its own number)  ⇄  You (your personal number)
```
The team chats with Chitti; you message it from your own number, and every reply lands in the dashboard inbox.

**Option B — Chitti runs on your own number**
```
Your team + your contacts  →  your WhatsApp  ⇄  Chitti 🤖 (linked as your second device)
```
No extra SIM. Chitti reads incoming chats and keeps them in the inbox, and everything you and your team write is logged against the right member or client.
Your personal number and team numbers accept local formats like `01712345678` and convert them to `+880…` automatically.

> With Option B, Chitti can see and send as you. Don't use that number for private chats, and consider Settings → *People outside your team* → **Log only**
> so it never replies on your behalf.

Switch either way in **Settings → WhatsApp**, and the **WhatsApp setup** wizard adapts to the option you pick (QR code or pairing code, webhook, team intro).

| What a good manager does | What Chitti does |
| --- | --- |
| Asks the team for updates | Messages every active member each workday morning (with their last plan and due tasks) |
| Follows up | Reminds anyone who hasn't replied; marks missed check-ins |
| Checks the work | Keeps each reply as **Completed / In progress / Blockers / Status** and flags anyone who stays blocked |
| Tracks tasks | Assign tasks in the dashboard, notify the assignee on WhatsApp, move status and flag overdue work |
| Sends messages for you | Broadcast to the whole team from the dashboard, or message any thread by hand from the inbox |
| Reports to you | Home page shows updates in, blockers, missed check-ins, overdue tasks and unread messages live |

## Remote support (AnyDesk-style, nothing third-party)

Built in: the dashboard asks a teammate for their PC and Chitti carries the whole session — no
RustDesk, no TeamViewer, no relay service.

1. **Remote support → pick a teammate → Ask for access.** They get a WhatsApp message with a private link.
2. The link opens a page with one button. It runs **our own helper**: a single PowerShell script that streams the screen to *this* server and applies your mouse and keyboard. Nothing to install, no account, no other server involved.
3. The dashboard shows their screen live at `/support/view/<token>` — click to type, move to steer. **End** (or the teammate closing the window) stops it instantly.

The link is single-purpose, expires in two hours, and the helper exits the moment you close the session. Frames live in memory only — nothing is written to disk or to any backup.

> Windows-first: the helper uses the screen and input APIs already in Windows. macOS/Linux helpers are not included yet.

## Setup (≈10 minutes)

1. **Environment variables**

   | Variable | Description |
   | --- | --- |
   | `DATABASE_URL` | PostgreSQL connection |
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
3. Set your timezone, workdays and check-in / reminder times in **Settings**.

## 24/7 reliability

- A scheduler starts with the server and runs every minute in your timezone; jobs are idempotent (`job_runs` table).
- Chitti's WhatsApp link is verified every 5 minutes and on every `CONNECTION_UPDATE` event; disconnects show a red banner on the dashboard.
- The first message anyone receives from Chitti's new number always includes a short introduction.
- On serverless hosting, call `GET /api/cron/tick` every few minutes from any cron service.

## Publishing to GitHub

The repo is ready to push — `git init` has been run with one commit:

```bash
git remote add origin git@github.com:RatuleBin/chitti.git   # or the https:// URL
git push -u origin main
```

If you'd rather create a brand-new repo from the command line (needs the `gh` CLI):

```bash
gh repo create chitti-ai-team-manager --public --source=. --push
```

`.env` is git-ignored; `.env.example` documents every variable.

## Try it without WhatsApp

Add a member on the **Team** page with a placeholder number to try the dashboard. Nothing is sent to WhatsApp until a real Evolution API
instance is linked; messages are stored in the inbox instead.

## Development

```bash
npm install
npx drizzle-kit push
npm run dev
```
