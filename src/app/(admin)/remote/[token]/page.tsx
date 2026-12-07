import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import RemoteScreen from "@/components/RemoteScreen";
import { Card, PageHeader } from "@/components/ui";
import { getSession } from "@/lib/remote";

export const dynamic = "force-dynamic";
export const metadata = { title: "Remote control" };

export default async function RemotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = getSession(token);
  if (!session) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Controlling ${session.memberName}`}
        description="Your mouse and keyboard on their PC through Chitti's own relay. Nothing third-party is involved, and it stops the moment either side closes the session."
        actions={
          <Link href="/support" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900">
            <ArrowLeft className="size-3.5" /> Remote support
          </Link>
        }
      />
      <Card className="p-3 sm:p-4">
        <RemoteScreen token={token} />
      </Card>
    </div>
  );
}
