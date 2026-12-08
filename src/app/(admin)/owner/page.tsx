import { Lock } from "lucide-react";
import OwnerNotes from "@/components/OwnerNotes";
import { PageHeader } from "@/components/ui";
import { listOwnerNotes } from "@/lib/owner-notes";

export const metadata = { title: "Owner notes" };
export const dynamic = "force-dynamic";

export default async function OwnerNotesPage() {
  const notes = await listOwnerNotes();
  const open = notes.filter((n) => !n.done).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1">
            <Lock className="size-3" /> Only you
          </span>
        }
        title="Owner notes"
        description="Leads who may buy later, ideas, promises, things to remember — kept here for your eyes only."
        actions={<span className="text-xs font-medium text-slate-500">{open} open · {notes.length} total</span>}
      />
      <OwnerNotes initialNotes={notes} />
    </div>
  );
}
