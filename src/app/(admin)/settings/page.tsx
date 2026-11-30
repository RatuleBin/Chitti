import SettingsForm from "@/components/SettingsForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div>
      <SettingsForm />
    </div>
  );
}
