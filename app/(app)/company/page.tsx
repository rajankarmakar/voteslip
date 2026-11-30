import { requireUserOrNotFound } from "@/lib/auth";
import { getCompany } from "@/lib/data/company";
import { getSettings } from "@/lib/data/settings";
import { CompanyForm } from "./CompanyForm";

// Design: design/screens/13-company.html
// ("সক্রিয়" from the design is left out: a user has exactly one company profile.)
export default async function CompanyPage() {
  const userId = await requireUserOrNotFound();
  const [company, settings] = await Promise.all([getCompany(userId), getSettings(userId)]);
  return (
    <>
      <div>
        <h1>কোম্পানি সেটআপ</h1>
        <p className="sub">প্রতিষ্ঠানের তথ্য ও লোগো</p>
      </div>
      <CompanyForm company={company} digits={settings.digits} />
    </>
  );
}
