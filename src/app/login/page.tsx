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
    <div className="grid min-h-dvh place-items-center bg-slate-50 p-4">
      <LoginForm next={next} enabled={isAuthEnabled(s?.adminPassword)} companyName={s?.companyName} />
    </div>
  );
}
