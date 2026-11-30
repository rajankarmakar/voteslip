"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CandidateView } from "@/lib/data/candidates";
import { ImagePick, PICK_ERRORS, UPLOAD_ERRORS, uploadImage } from "@/components/ImagePick";
import { IMAGE_MAX_SIDE, reencodeImage } from "@/lib/reencode";
import { deleteCandidateAction, removeCandidateImageAction, saveCandidateAction } from "./actions";

type Kind = "photo" | "symbol";

const SAVED = { ok: true, message: "সংরক্ষিত হয়েছে" };
const IMAGE_FAILED = { ok: false, message: "তথ্য সংরক্ষিত, কিন্তু ছবি আপলোড হয়নি।" };

/** `saved` comes from the URL after a new candidate remounts under its id. */
export function CandidateForm({ candidate, saved }: { candidate: CandidateView | null; saved?: string }) {
  const router = useRouter();
  // Re-encoded images waiting for save, with a blob: URL for the preview.
  // Kept after upload so the old (now deleted) image never flashes back before the refresh.
  const [images, setImages] = useState<Record<Kind, { blob: Blob; url: string; uploaded: boolean } | null>>({
    photo: null,
    symbol: null,
  });
  const [pickError, setPickError] = useState<Record<Kind, string | null>>({ photo: null, symbol: null });
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(
    saved === "1" ? SAVED : saved === "partial" ? IMAGE_FAILED : null,
  );
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [deleting, startDelete] = useTransition();
  const [removing, setRemoving] = useState<Kind | null>(null);
  // Removed on the server: hide the old (now deleted) image until the refresh arrives.
  const [removed, setRemoved] = useState<Record<Kind, boolean>>({ photo: false, symbol: false });

  const savedUrl = (kind: Kind) =>
    removed[kind] ? null : ((kind === "photo" ? candidate?.photoUrl : candidate?.symbolUrl) ?? null);
  const hasImage = (kind: Kind) => !!(images[kind] || savedUrl(kind));

  /** "ছবি সরান" / "প্রতীক সরান": drop an unsaved pick and/or delete the saved image. */
  async function remove(kind: Kind) {
    setPickError((e) => ({ ...e, [kind]: null }));
    const pending = images[kind];
    const onServer = !!candidate && (!!savedUrl(kind) || !!pending?.uploaded);
    if (onServer) {
      setRemoving(kind);
      const r = await removeCandidateImageAction({ candidateId: candidate!.id, kind });
      setRemoving(null);
      if (!r.ok) return setStatus({ ok: false, message: "ছবি সরানো যায়নি। আবার চেষ্টা করুন।" });
    }
    if (pending) URL.revokeObjectURL(pending.url);
    setImages((i) => ({ ...i, [kind]: null }));
    if (onServer) {
      setRemoved((r) => ({ ...r, [kind]: true }));
      setStatus({ ok: true, message: kind === "photo" ? "প্রার্থীর ছবি সরানো হয়েছে" : "প্রতীকের ছবি সরানো হয়েছে" });
      router.refresh();
    }
  }

  async function pick(kind: Kind, file: File | undefined) {
    setPickError((e) => ({ ...e, [kind]: null }));
    if (!file) return;
    const r = await reencodeImage(file, IMAGE_MAX_SIDE[kind]);
    if (!r.ok) return setPickError((e) => ({ ...e, [kind]: PICK_ERRORS[r.error] }));
    const url = URL.createObjectURL(r.blob);
    setRemoved((x) => ({ ...x, [kind]: false })); // a new image replaces the removed one
    setImages((i) => {
      if (i[kind]) URL.revokeObjectURL(i[kind].url);
      return { ...i, [kind]: { blob: r.blob, url, uploaded: false } };
    });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const saved = await saveCandidateAction(new FormData(e.currentTarget));
      if (!saved.ok) return setStatus(saved);
      for (const kind of ["photo", "symbol"] as const) {
        const img = images[kind];
        if (!img || img.uploaded) continue;
        try {
          await uploadImage({ kind, candidateId: saved.id }, img.blob);
          setImages((i) => (i[kind] === img ? { ...i, [kind]: { ...img, uploaded: true } } : i));
        } catch (err) {
          const code = err instanceof Error ? err.message : "";
          setStatus({ ok: false, message: `${IMAGE_FAILED.message} ${UPLOAD_ERRORS[code] ?? ""}`.trim() });
          router.replace(`/candidates?id=${saved.id}&saved=partial`);
          router.refresh();
          return;
        }
      }
      setStatus(SAVED);
      router.replace(`/candidates?id=${saved.id}&saved=1`);
      router.refresh();
    } catch {
      setStatus({ ok: false, message: "সংরক্ষণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="row">
        <fieldset className="card col flex flex-col gap-3" style={{ flex: 2, minWidth: 300 }} disabled={busy}>
          <legend className="sr-only">প্রার্থীর তথ্য</legend>
          {candidate && <input type="hidden" name="id" value={candidate.id} />}
          <label className="lbl">
            পদের নাম
            <input className="in" type="text" name="position" maxLength={80} required defaultValue={candidate?.position ?? ""} />
          </label>
          <label className="lbl">
            প্রার্থীর নাম
            <input className="in" type="text" name="name" maxLength={120} required defaultValue={candidate?.name ?? ""} />
          </label>
          <label className="lbl">
            প্রতীক
            <input className="in" type="text" name="symbolName" maxLength={60} defaultValue={candidate?.symbolName ?? ""} />
          </label>
          <label className="lbl">
            স্লোগান
            <input className="in" type="text" name="slogan" maxLength={200} defaultValue={candidate?.slogan ?? ""} />
          </label>
          <label className="lbl">
            ভোটের তারিখ
            <input
              className="in"
              type="date"
              name="electionDate"
              min="2000-01-01"
              max="2100-12-31"
              defaultValue={candidate?.electionDate ?? ""}
            />
          </label>
        </fieldset>

        <div className="col">
          <div className="card">
            <h2>ছবি ও প্রতীক</h2>
            <div className="row">
              {(
                [
                  ["photo", "প্রার্থীর ছবি", "ছবি সরান"],
                  ["symbol", "প্রতীকের ছবি", "প্রতীক সরান"],
                ] as const
              ).map(([kind, label, removeLabel]) => (
                <div key={kind} className="flex flex-col items-center gap-2">
                  <ImagePick
                    label={label}
                    currentUrl={removing === kind ? null : savedUrl(kind)}
                    previewUrl={images[kind]?.url ?? null}
                    error={pickError[kind]}
                    disabled={busy || removing !== null}
                    onPick={(f) => pick(kind, f)}
                  />
                  {hasImage(kind) && (
                    <button
                      type="button"
                      className="btn o !min-h-9 !px-3 !py-1 text-[14px]"
                      style={{ color: "#B42318", borderColor: "#B42318" }}
                      disabled={busy || removing !== null}
                      onClick={() => remove(kind)}
                      aria-label={`${label} সরান`}
                    >
                      {removing === kind ? "সরানো হচ্ছে…" : removeLabel}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="sub mt-2 text-[13px]">JPG, PNG বা WebP। আপলোডের আগে ছবি থেকে লোকেশনসহ সব মেটাডেটা মুছে ফেলা হয়।</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <button className="btn" type="submit" disabled={busy || deleting}>
          {busy ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ করুন"}
        </button>
        {candidate &&
          (armed ? (
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                className="btn"
                style={{ background: "#B42318" }}
                disabled={deleting}
                onClick={() =>
                  startDelete(async () => {
                    const r = await deleteCandidateAction(candidate.id);
                    if (!r.ok) return setStatus({ ok: false, message: "মোছা যায়নি" });
                    router.replace("/candidates");
                    router.refresh();
                  })
                }
              >
                {deleting ? "মুছছে…" : "নিশ্চিত, মুছুন"}
              </button>
              <button type="button" className="btn o" disabled={deleting} onClick={() => setArmed(false)}>
                বাতিল
              </button>
            </span>
          ) : (
            <button type="button" className="btn o" disabled={busy} onClick={() => setArmed(true)}>
              প্রার্থী মুছুন
            </button>
          ))}
        <p role="status" aria-live="polite" className={status?.ok === false ? "text-red-700" : "text-primary"}>
          {status?.message}
        </p>
      </div>
    </form>
  );
}
