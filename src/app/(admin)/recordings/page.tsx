import Link from "next/link";
import { Video } from "lucide-react";
import RecorderStudio from "@/components/RecorderStudio";
import { PageHeader, btn } from "@/components/ui";
import { listRecordings } from "@/lib/recordings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recordings" };

export default async function RecordingsPage() {
  const recordings = await listRecordings();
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
      <RecorderStudio initial={recordings} />
    </div>
  );
}
