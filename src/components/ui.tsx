import { Fragment, type ReactNode } from "react";
import { avatarColor, cn, initials } from "@/lib/utils";

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-xl bg-linear-to-b from-emerald-500 to-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-emerald-600/20 ring-1 ring-inset ring-emerald-500/30 transition-all duration-150 hover:from-emerald-600 hover:to-emerald-700 hover:shadow-md hover:shadow-emerald-600/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-all duration-150 hover:border-slate-300 hover:bg-slate-50/90 hover:text-slate-900 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  ghost:
    "inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100/90 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  danger:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-600 shadow-xs transition-all duration-150 hover:border-rose-300 hover:bg-rose-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
};

export const inputCls =
  "w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none transition-all duration-150 placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/12";

export function Pill({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-tight ring-1 ring-inset",
        className ?? "bg-slate-100/90 text-slate-600 ring-slate-200/80",
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const dims = size === "lg" ? "size-14 text-lg" : size === "sm" ? "size-8 text-xs" : "size-10 text-sm";
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white shadow-xs ring-2 ring-white",
        dims,
        avatarColor(name),
      )}
    >
      {initials(name)}
    </div>
  );
}

export function Card({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div
      id={id}
      className={cn(
        "rounded-2xl border border-slate-200/80 bg-white/95 shadow-[0_1px_3px_0_rgba(15,23,42,0.04),0_1px_2px_-1px_rgba(15,23,42,0.04)] backdrop-blur-xs",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-600">{eyebrow}</p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[26px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const WA_RE = new RegExp(
  "(https?:\\/\\/[^\\s<>()]+[^\\s<>().,!?;:'\"])|(?<![\\w*])\\*([^*\\n]+)\\*(?![\\w*])|(?<![\\w_])_([^_\\n]+)_(?![\\w_])|(?<![\\w~])~([^~\\n]+)~(?![\\w~])",
  "g",
);

/** Renders WhatsApp formatting (*bold*, _italic_, ~strike~) and clickable links. */
export function WaText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(WA_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(<Fragment key={key++}>{text.slice(last, idx)}</Fragment>);
    if (m[1]) {
      nodes.push(
        <a key={key++} href={m[1]} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
          {m[1]}
        </a>,
      );
    } else if (m[2]) nodes.push(<strong key={key++} className="font-semibold">{m[2]}</strong>);
    else if (m[3]) nodes.push(<em key={key++}>{m[3]}</em>);
    else if (m[4]) nodes.push(<s key={key++}>{m[4]}</s>);
    last = idx + m[0].length;
  }
  if (last < text.length) nodes.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  return <>{nodes}</>;
}

export function Stars({ value }: { value: number | null }) {
  if (!value) return <span className="text-xs text-slate-300">—</span>;
  const v = Math.min(5, Math.max(1, Math.round(value)));
  return (
    <span className="text-xs tracking-tight text-amber-500" title={`Update quality ${v}/5`}>
      {"★".repeat(v)}
      <span className="text-slate-200">{"★".repeat(5 - v)}</span>
    </span>
  );
}
