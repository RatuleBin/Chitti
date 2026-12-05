import Link from "next/link";
import { Video } from "lucide-react";
import RecorderStudio from "@/components/RecorderStudio";
import { PageHeader, btn } from "@/components/ui";
import { asc, eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { listRecordings } from "@/lib/recordings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recordings" };

export default async function RecordingsPage() {
  await ensureDb();
  const [recordings, team] = await Promise.all([
    listRecordings(),
    db.select({ id: members.id, name: members.name }).from(members).where(eq(members.active, true)).orderBy(asc(members.name)),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Recordings"
        description="Record your whole screen, a single window or a tab with voice and camera — then send one link anyone can watch, no login"
        actions={
          <Link href="/call" className={btn.secondary}>
            <Video /> Call room
          </Link>
        }
      />
      <RecorderStudio initial={recordings} members={team} />
    </div>
  );
}
