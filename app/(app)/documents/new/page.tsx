import { requireUserOrNotFound } from "@/lib/auth";
import { hasGeoData, listGeo } from "@/lib/data/geo";
import { getSettings } from "@/lib/data/settings";
import { UploadForm } from "./UploadForm";

// Design: design/screens/02-documents-new.html
export default async function NewDocumentPage() {
  const userId = await requireUserOrNotFound();
  const [settings, geo] = await Promise.all([getSettings(userId), hasGeoData()]);
  const divisions = geo ? await listGeo("division") : [];
  return (
    <>
      <div>
        <h1>ভোটার তালিকা আপলোড</h1>
        <p className="sub">পিডিএফ দিন এবং এলাকার তথ্য নির্বাচন করুন</p>
      </div>
      <UploadForm divisions={divisions} digits={settings.digits} />
    </>
  );
}
