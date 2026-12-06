import { notFound } from "next/navigation";
import RemoteViewer from "@/components/RemoteViewer";
import { getSettings } from "@/lib/settings";
import { getSupportSession } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata = { title: "Remote screen" };

export default async function SupportViewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await getSupportSession(token);
  if (!row) notFound();
  const s = await getSettings();

  return (
    <RemoteViewer
      token={row.token}
      memberName={row.memberName}
      note={row.note}
      ownerName={s.ownerName || "you"}
    />
  );
}
