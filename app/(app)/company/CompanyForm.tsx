"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePick, PICK_ERRORS, UPLOAD_ERRORS, uploadImage } from "@/components/ImagePick";
import type { CompanyView } from "@/lib/data/company";
import { IMAGE_MAX_SIDE, reencodeImage } from "@/lib/reencode";
import { fmtDigits } from "@/lib/text";
import { removeLogoAction, saveCompanyAction } from "./actions";

export function CompanyForm({ company, digits }: { company: CompanyView; digits: "bn" | "en" }) {
  const router = useRouter();
  // Re-encoded logo waiting for save; kept after upload so the old one never flashes back.
  const [logo, setLogo] = useState<{ blob: Blob; url: string; uploaded: boolean } | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, startRemove] = useTransition();

  async function pick(file: File | undefined) {
    setPickError(null);
    if (!file) return;
    const r = await reencodeImage(file, IMAGE_MAX_SIDE.logo);
    if (!r.ok) return setPickError(PICK_ERRORS[r.error]);
    if (logo) URL.revokeObjectURL(logo.url);
    setLogo({ blob: r.blob, url: URL.createObjectURL(r.blob), uploaded: false });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const saved = await saveCompanyAction(new FormData(e.currentTarget));
      if (!saved.ok) return setStatus(saved);
      if (logo && !logo.uploaded) {
        try {
          await uploadImage({ kind: "logo" }, logo.blob);
          setLogo({ ...logo, uploaded: true });
        } catch (err) {
          const code = err instanceof Error ? err.message : "";
          setStatus({ ok: false, message: `তথ্য সংরক্ষিত, কিন্তু লোগো আপলোড হয়নি। ${UPLOAD_ERRORS[code] ?? ""}`.trim() });
          return router.refresh();
        }
      }
      setStatus(saved);
      router.refresh();
    } catch {
      setStatus({ ok: false, message: "সংরক্ষণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।" });
    } finally {
      setBusy(false);
    }
  }

  const hasLogo = !!(logo || company.logoUrl);

  return (
    <form onSubmit={onSubmit} className="row" style={{ alignItems: "flex-start" }}>
      <fieldset className="card col flex flex-col gap-3" style={{ flex: 2, minWidth: 320 }} disabled={busy}>
        <legend className="sr-only">প্রতিষ্ঠানের তথ্য</legend>
        <label className="lbl">
          প্রতিষ্ঠানের নাম
          <input className="in" type="text" name="name" maxLength={120} placeholder="যেমন: আমার প্রিন্টিং প্রেস" defaultValue={company.name ?? ""} />
        </label>
        <label className="lbl">
          ঠিকানা
          <input className="in" type="text" name="address" maxLength={300} placeholder="যেমন: মুরাদনগর, কুমিল্লা" defaultValue={company.address ?? ""} />
        </label>
        <label className="lbl">
          মোবাইল
          <input
            className="in"
            type="tel"
            name="mobile"
            maxLength={20}
            inputMode="tel"
            placeholder={fmtDigits("01XXXXXXXXX", digits)}
            defaultValue={company.mobile ? fmtDigits(company.mobile, digits) : ""}
          />
        </label>
        <div className="flex flex-wrap items-center gap-4">
          <button className="btn" type="submit" disabled={busy || removing}>
            {busy ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
          </button>
          <p role="status" aria-live="polite" className={status?.ok === false ? "text-red-700" : "text-primary"}>
            {status?.message}
          </p>
        </div>
      </fieldset>

      <div className="card col">
        <h2>লোগো</h2>
        <ImagePick
          label="লোগো"
          currentUrl={company.logoUrl}
          previewUrl={logo?.url ?? null}
          error={pickError}
          disabled={busy || removing}
          onPick={pick}
          width={220}
          height={140}
        />
        {hasLogo && (
          <button
            type="button"
            className="btn o mt-3"
            disabled={busy || removing}
            onClick={() =>
              startRemove(async () => {
                if (logo && !logo.uploaded) {
                  URL.revokeObjectURL(logo.url);
                  setLogo(null);
                  if (!company.logoUrl) return;
                }
                await removeLogoAction();
                setLogo(null);
                router.refresh();
              })
            }
          >
            লোগো সরান
          </button>
        )}
        <p className="sub mt-2 text-[13px]">প্রেস রিপোর্টে প্রতিষ্ঠানের নাম ও লোগো ছাপা হবে।</p>
      </div>
    </form>
  );
}
