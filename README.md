<img src="public/brand/logo.png" alt="Chitti" width="112" align="right" />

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
| Asks the team for updates | Messages every active member each workday morning (with their last plan and due tasks). A teammate can save a **second WhatsApp number** on their profile — check-ins, reminders, task notices and broadcasts then go to both numbers, and replies from either number land in their conversation |
| Follows up | Reminds anyone who hasn't replied; marks missed check-ins |
| Checks the work | Keeps each reply as **Completed / In progress / Blockers / Status** and flags anyone who stays blocked |
| Tracks tasks | Assign tasks in the dashboard (one person or several who share it, each with the lead shown first), notify everyone assigned on WhatsApp, move status and flag overdue work. Shared tasks appear in each person's check-in, portal page and column on the board |
| Sends messages for you | Broadcast to the whole team from the dashboard, or message any thread by hand from the inbox |
| Keeps a team chat | One conversation for the whole agency, opened from the dashboard and from every teammate's portal link; each line shows the writer's name and job title. People can answer a line (quoted), edit their own for 15 minutes, delete their own, react with an icon and attach a photo (resized in the browser); the owner can delete anything and pin one line for everyone. When the owner posts, every teammate also gets the line on WhatsApp ("Ratul posted in the team chat: "…" Read it and reply here: <their portal link, opened on the chat tab>") — on by default, switchable in Settings or per message. Chitti never writes in the chat: it **reads** every line and remembers what matters — a blocker, work called done, a question for you — ties it to the task it is about, lists it under "Chitti noticed" on the chat page, and raises it on the home page and in "My read" ("Mehedi said in the team chat that they are blocked on …"). Your WhatsApp commands still work on WhatsApp, not in the chat |
| Takes orders by message | Text Chitti from your own WhatsApp: "how is the team doing", "who has not updated yet", "tell Piash to call me" (or "tell everyone …"), "assign Piash to fix the login bug by Friday" (or "assign Piash and Rakib to …" to share it), "polish: <draft>", "remind me to call the client on Friday at 5pm", "send 8801712345678 <message>", "check in with the team", "remind the team". Each one is carried out and answered on the same chat; anything else gets the list of commands |
| Reports to you | Home page shows updates in, blockers, missed check-ins, overdue tasks and unread messages live |
| Knows your people | Teammates and clients can have a profile picture or logo — click any avatar to add, change or remove it; zoom, drag and rotate to frame it just right before saving. Teammates can set their own photo from their portal link, and the picture follows them through tasks, projects, payments and the inbox |
| Remembers what you tell it | Owner notes are yours alone; give a note a date ("client needs a website on 18 Feb") and on that morning Chitti messages you the note |
| Reads the board like a senior operator | Every task brief carries the definition of done for its kind of work (web, design, marketing, content, QA, client work). The evening summary and the home page end with "My read": the three or four things a fifteen year agency veteran would raise first, each with what to do about it (a late invoice while the team keeps building, a launch due tomorrow with no update, someone blocked for days, a client waiting on a reply). Ask "what should I watch" or "review <task>" on WhatsApp for the same judgement on demand |

## Screen sharing — inside a video call

Open **Calls**, pick a teammate and send them the link; they join from the browser. Either person can share a window, browser tab or the whole display while the call continues.

1. Press **Share screen** and choose what to show in the browser's picker. The shared picture replaces the camera tile on the other side; voice keeps coming from the mic.
2. Press **Stop sharing** in the call or use the browser's sharing indicator to stop. **Leave** exits the call.

Existing `/s/<token>` links still open the browser-only support share and can be watched at `/support/view/<token>`; the old `/support` page redirects to `/call`.

### The browser-only share link (older links)

Nothing is downloaded, on either side. There is no third-party app: the picture goes straight from their browser to yours over WebRTC, and only the tiny handshake passes through this server. The viewer can point at something or send a short note; the teammate makes any clicks themselves.

If the two networks refuse a direct connection (strict office Wi-Fi, mobile data), the teammate's page silently switches to a slow still-frame fallback through this server, and the viewer says **Live · relayed** instead of **Live · direct** so the mode is never a mystery.

### Adding a relay (recommended for phones)

A free STUN server gets most homes connected. A TURN relay gets *everything* connected, including mobile data and corporate firewalls. Point Chitti at any TURN server — the built-in `coturn` on the same VPS is enough — with four environment variables and restart:

```bash
TURN_URL=turn:chitti.ranstechdigital.com:3478
TURN_USERNAME=chitti
TURN_CREDENTIAL=<a long random secret>
```

`GET /api/rtc` hands these to both browsers; nothing is baked into the build, so changing them needs only a restart. Leave them blank and Chitti keeps working with STUN only.

## Video calls — send a link, they are in the room

**Call Room → pick a teammate → Video room → Send call link.** They get a WhatsApp message; tapping the link opens `/j/<token>` in their browser, one press switches the camera and mic on, and both of you are in the same private room. Nothing to install, no login for them.

Before anything is captured there is a **lobby**: pick the camera and microphone, watch yourself, watch the mic meter move, then join. Inside the room you get a running timer, who is present, a reconnecting indicator when the network dips, keyboard shortcuts (M mute, V camera), device switching without dropping the call, full screen on a big screen, and controls sized for a thumb on a phone. If nobody has arrived yet the room says so and offers the link instead of showing a black rectangle.

- The room name is derived from that teammate's long portal token, so nobody else can guess or join it.
- Each link expires after 12 hours. Sending again mints a fresh one.
- The call itself is peer to peer (video and sound travel between the two browsers); `/api/call` carries only the handshake. The same TURN relay above makes calls work across strict networks too.
- Copy the link and send it by hand if WhatsApp is not connected yet.

> Screen sharing lets the other person view the window or display you choose. It does not give them control of your computer, and you can stop sharing at any time.

## Setup (≈10 minutes)

1. **Environment variables**

   | Variable | Description |
   | --- | --- |
   | `DATABASE_URL` | PostgreSQL connection |
      | `EVOLUTION_API_URL` | Your Evolution API server, e.g. `https://evo.example.com` |
   | `EVOLUTION_API_KEY` | Evolution API **global** API key |
   | `EVOLUTION_INSTANCE` | Instance name for Chitti's number (default `chitti`) |
   | `WEBHOOK_SECRET` | Optional — protects the Evolution and Gmail webhooks; added to the webhook URL automatically. When unset, Chitti mints its own secret on first use and keeps it in Settings, so the webhook is never open |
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
- Recordings are uploaded in parts of 12 MB and kept on disk under `data/recordings` (never in the database). If you put Nginx in front of Chitti, allow request bodies of at least 20 MB (`client_max_body_size 20m;`) — its 1 MB default rejects every recording with a 413. `scripts/update-vps.sh` sets this for you (and verifies it after the reload). Should a proxy in front of the app still refuse a part, the recorder automatically retries in smaller pieces (down to 400 KB), so saving works even on a server whose limit was never raised. Next.js has a limit of its own (`experimental.proxyClientMaxBodySize` in `next.config.ts`, also 20 MB) above which it silently truncates a request body, so change both together if you ever change the part size.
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
