import LoginForm from "@/components/LoginForm";
import { isAuthEnabled } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const s = await getSettings().catch(() => null);
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-slate-950 p-4">
      <div className="pointer-events-none absolute -left-40 -top-40 size-[28rem] rounded-full bg-emerald-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 size-[28rem] rounded-full bg-teal-400/20 blur-3xl" />
      <div className="relative flex w-full justify-center">
        <LoginForm next={next} enabled={isAuthEnabled(s?.adminPassword)} companyName={s?.companyName} />
      </div>
    </div>
  );
}
