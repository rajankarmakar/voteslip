import { requireUserOrNotFound } from "@/lib/auth";

// Placeholder; real dashboard in PR 4 (design/screens/01-dashboard.html).
export default async function DashboardPage() {
  await requireUserOrNotFound();
  return (
    <>
      <div>
        <h1>ড্যাশবোর্ড</h1>
        <p className="sub">সংক্ষিপ্ত অবস্থা</p>
      </div>
      <div className="card">ড্যাশবোর্ড শীঘ্রই আসছে।</div>
    </>
  );
}
