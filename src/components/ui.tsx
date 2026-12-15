import { Fragment, type ReactNode } from "react";
import { splitOnUrls } from "@/lib/url";
import { avatarColor, cn, initials } from "@/lib/utils";

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(106,84,230,0.28)] transition-all duration-150 hover:bg-brand-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  ghost:
    "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
  danger:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-600 transition-all duration-150 hover:border-rose-300 hover:bg-rose-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
};

export const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-all duration-150 placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";

export function Pill({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        className ?? "bg-slate-100 text-slate-600 ring-slate-200/80",
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({
  name,
  size = "md",
  src,
  shape = "circle",
}: {
  name: string;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  /** Profile picture as a data URL; initials are shown when empty. */
  src?: string | null;
  /** People are circles; an organisation's logo sits better in a rounded square. */
  shape?: "circle" | "rounded";
}) {
  const dims =
    size === "2xl" ? "size-20 text-xl" : size === "xl" ? "size-14 text-base" : size === "lg" ? "size-11 text-sm" : size === "sm" ? "size-8 text-xs" : "size-9 text-xs";
  const round = shape === "rounded" ? "rounded-xl" : "rounded-full";
  if (src) {
    // Data URLs are tiny and already in memory; the plain img tag keeps the Avatar usable anywhere.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" draggable={false} className={cn("shrink-0 object-cover shadow-2xs ring-2 ring-white", round, dims)} />;
  }
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center font-semibold text-white shadow-2xs ring-2 ring-white",
        round,
        dims,
        avatarColor(name),
      )}
    >
      {initials(name)}
    </div>
  );
}

const BRAND_SIZES = { 7: "size-7", 8: "size-8", 9: "size-9", 10: "size-10", 12: "size-12" } as const;

/**
 * Chitti's logo on a white tile shaped like the favicon, so it reads on the white sidebar as well
 * as on the dark hero of the login and portal pages. `logo.png` is the mark with a transparent
 * background; scripts/make-brand-assets.py derives it and the favicons from the owner's artwork.
 */
export function BrandMark({ size = 8, className }: { size?: keyof typeof BRAND_SIZES; className?: string }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-[24%] bg-white shadow-2xs ring-1 ring-black/5",
        BRAND_SIZES[size],
        className,
      )}
    >
      {/* A static asset, not a content image: the plain img tag keeps this usable anywhere. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo.png" alt="" draggable={false} className="h-[84%] w-[84%] object-contain" />
    </span>
  );
}

export function Card({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div
      id={id}
      className={cn(
        "rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04),0_1px_2px_rgba(15,23,42,0.02)]",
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
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 pb-1 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</p>
        )}
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const WA_RE = new RegExp(
  "(https?:\\/\\/[^\\s<>()]+[^\\s<>().,!?;:'\"])|(?<![\\w*])\\*([^*\\n]+)\\*(?![\\w*])|(?<![\\w_])_([^_\\n]+)_(?![\\w_])|(?<![\\w~])~([^~\\n]+)~(?![\\w~])",
  "g",
);

export function WaText({ text, className }: { text: string; className?: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(WA_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    if (m[1]) {
      out.push(
        <a key={k++} href={m[1]} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
          {m[1]}
        </a>,
      );
    } else if (m[2]) out.push(<strong key={k++} className="font-semibold">{m[2]}</strong>);
    else if (m[3]) out.push(<em key={k++}>{m[3]}</em>);
    else if (m[4]) out.push(<s key={k++}>{m[4]}</s>);
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return (
    <span className={cn("whitespace-pre-wrap break-words", className)}>
      {out.map((node, i) => (
        <Fragment key={i}>{node}</Fragment>
      ))}
    </span>
  );
}

export function Stars({ value }: { value: number | null }) {
  if (!value) return <span className="text-xs text-slate-400">—</span>;
  const n = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5 text-xs" title={`Update clarity ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= n ? "text-amber-400" : "text-slate-300"}>
          ★
        </span>
      ))}
    </span>
  );
}

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white/80 px-6 py-12 text-center">
      <div className="grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-200">{icon}</div>
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Plain text (task notes, project briefs) with any web address turned into a link that opens in a new tab. */
export function LinkText({ text, className }: { text: string; className?: string }) {
  const pieces = splitOnUrls(text);
  if (pieces.every((p) => p.kind === "text")) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {pieces.map((p, i) =>
        p.kind === "url" ? (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700"
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </span>
  );
}
