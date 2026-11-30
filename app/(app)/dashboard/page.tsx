import { UserButton } from "@clerk/nextjs";
import { requireUserOrNotFound } from "@/lib/auth";

// Placeholder; real dashboard in PR 4 (design/screens/01-dashboard.html).
export default async function DashboardPage() {
  await requireUserOrNotFound();
  return (
    <main className="flex flex-1 flex-col gap-4 p-6">
      <header className="flex items-center justify-between rounded-card border border-border bg-white p-4">
        <h1 className="text-xl font-semibold text-primary">ড্যাশবোর্ড</h1>
        <UserButton />
      </header>
      <p className="text-ink/70">লগইন সফল। ড্যাশবোর্ড শীঘ্রই আসছে।</p>
    </main>
  );
}
