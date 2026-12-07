import LoginForm from "@/components/LoginForm";
import { Bot, CheckCircle2, Lock, MonitorPlay, Sparkles } from "lucide-react";
import { isAuthEnabled } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const HIGHLIGHTS = [
  { icon: CheckCircle2, text: "WhatsApp check-ins, updates and reminders in one thread" },
  { icon: Sparkles, text: "Tasks, clients, invoices and follow-ups that stay in sync" },
  { icon: MonitorPlay, text: "Screen recordings with a link anyone can open" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const expired = sp.expired === "1";
  const s = await getSettings().catch(() => null);
  const company = s?.companyName || "RansTech Digital";
  const enabled = isAuthEnabled(s?.adminPassword);

  return (
    <div className="min-h-dvh bg-white lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-shell-900 p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-brand-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-0 size-96 rounded-full bg-brand-500/15 blur-3xl" />

        <div className="relative flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-lg">
            <Bot className="size-4.5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">{company}</p>
            <p className="text-[11px] text-slate-500">{s?.assistantName || "Chitti"} workspace</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-300">Your agency, one tab</p>
          <h1 className="mt-3 text-[34px] font-semibold leading-[1.15] tracking-tight text-white">
            Run the whole studio without opening ten apps.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Chat, tasks, clients, paperwork and screen recordings — everything your team needs, quietly in one place.
          </p>
          <ul className="mt-7 space-y-3">
            {HIGHLIGHTS.map((item) => (
              <li key={item.text} className="flex items-start gap-2.5 text-[13px] leading-snug text-slate-300">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-brand-300">
                  <item.icon className="size-3.5" />
                </span>
                {item.text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-[11px] text-slate-500">
          <Lock className="size-3" /> Private to your team — nothing is shared unless you send a link.
        </p>
      </aside>

      {/* Form */}
      <main className="flex min-h-dvh items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white">
              <Bot className="size-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">{company}</p>
              <p className="text-[11px] text-slate-500">{s?.assistantName || "Chitti"} workspace</p>
            </div>
          </div>

          <LoginForm next={next} enabled={enabled} companyName={company} expired={expired} />
        </div>
      </main>
    </div>
  );
}
