"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { GeoOption } from "@/lib/data/geo";
import { MAX_PDF_BYTES, sniff } from "@/lib/files";
import { fmtDigits } from "@/lib/text";
import { loadGeoChildren } from "./actions";

const ELECTION_TYPES = [
  { value: "union_parishad", label: "ইউনিয়ন পরিষদ" },
  { value: "upazila_parishad", label: "উপজেলা পরিষদ" },
  { value: "pourashava", label: "পৌরসভা" },
  { value: "city_corporation", label: "সিটি কর্পোরেশন" },
  { value: "national", label: "জাতীয় সংসদ" },
] as const;

type Phase =
  | { k: "idle" }
  | { k: "working"; step: string; pct: number }
  | { k: "done"; documentId: string }
  | { k: "error"; message: string };

const ERRORS: Record<string, string> = {
  invalid_file: "ফাইলটি সঠিক পিডিএফ নয়।",
  rate_limited: "অনেকবার আপলোড হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।",
  invalid_request: "তথ্য সঠিক নয়। আবার দেখুন।",
  unauthorized: "আবার লগইন করুন।",
};

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "server_error");
  return data;
}

/** PUT with upload progress (fetch has no upload progress events). */
function putWithProgress(url: string, file: File, headers: Record<string, string>, onPct: (n: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("upload_failed")));
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.send(file);
  });
}

function GeoSelect(props: {
  label: string;
  name: string;
  options: GeoOption[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="col">
      <label className="lbl">
        {props.label}
        <select
          className="in"
          name={props.name}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          disabled={props.options.length === 0}
        >
          <option value="">— নির্বাচন করুন —</option>
          {props.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function UploadForm({ divisions, digits }: { divisions: GeoOption[]; digits: "bn" | "en" }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [geo, setGeo] = useState({ division: "", district: "", upazila: "", union: "" });
  const [opts, setOpts] = useState<{ district: GeoOption[]; upazila: GeoOption[]; union: GeoOption[] }>({
    district: [],
    upazila: [],
    union: [],
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const thisYear = new Date().getFullYear();
  const n = (v: number) => fmtDigits(v, digits);

  async function pickGeo(level: keyof typeof geo, value: string) {
    const order = ["division", "district", "upazila", "union"] as const;
    const idx = order.indexOf(level);
    const next = { ...geo, [level]: value };
    for (const l of order.slice(idx + 1)) next[l] = "";
    setGeo(next);
    const child = order[idx + 1];
    if (child && child !== "division") {
      const children = value ? await loadGeoChildren({ level: child, parentId: Number(value) }) : [];
      setOpts((o) => {
        const cleared = { ...o, [child]: children };
        for (const l of order.slice(idx + 2)) if (l !== "division") cleared[l] = [];
        return cleared;
      });
    }
  }

  async function chooseFile(f: File | undefined) {
    setFileError(null);
    setFile(null);
    if (!f) return;
    if (f.size > MAX_PDF_BYTES) return setFileError("ফাইল ২৫ MB-এর বেশি।");
    if (sniff(new Uint8Array(await f.slice(0, 8).arrayBuffer())) !== "pdf") return setFileError("এটি পিডিএফ ফাইল নয়।");
    setFile(f);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return setFileError("একটি পিডিএফ ফাইল বাছাই করুন।");
    const fd = new FormData(e.currentTarget);
    const num = (k: string) => (fd.get(k) ? Number(fd.get(k)) : null);
    try {
      setPhase({ k: "working", step: "ফাইল যাচাই হচ্ছে…", pct: 0 });
      const sha256 = await sha256Hex(file);
      const init = await postJson("/api/uploads/init", {
        contentType: "application/pdf",
        size: file.size,
        sha256,
        fileName: file.name,
        year: num("year"),
        electionType: fd.get("electionType") || null,
        divisionId: num("divisionId"),
        districtId: num("districtId"),
        upazilaId: num("upazilaId"),
        unionId: num("unionId"),
        wardNo: num("wardNo"),
        areaName: String(fd.get("areaName") ?? ""),
        centerName: String(fd.get("centerName") ?? ""),
        areaNo: String(fd.get("areaNo") ?? ""),
        gender: fd.get("gender"),
      });
      await putWithProgress(init.uploadUrl, file, init.headers, (pct) =>
        setPhase({ k: "working", step: "আপলোড হচ্ছে…", pct }),
      );
      setPhase({ k: "working", step: "সার্ভারে যাচাই হচ্ছে…", pct: 100 });
      await postJson("/api/uploads/complete", { documentId: init.documentId });
      setPhase({ k: "done", documentId: init.documentId });
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setPhase({ k: "error", message: ERRORS[code] ?? "আপলোড ব্যর্থ হয়েছে। আবার চেষ্টা করুন।" });
    }
  }

  if (phase.k === "done") {
    return (
      <div className="card flex flex-col gap-3">
        <h2>আপলোড সম্পন্ন</h2>
        <p className="sub">তালিকাটি সংরক্ষিত হয়েছে। এবার ক্রপ ও OCR চালান।</p>
        <div className="flex gap-3">
          <Link className="btn" href={`/documents/${phase.documentId}/process`}>
            ক্রপ ও OCR শুরু করুন
          </Link>
          <button className="btn o" type="button" onClick={() => (setFile(null), setPhase({ k: "idle" }))}>
            আরেকটি আপলোড
          </button>
        </div>
      </div>
    );
  }

  const busy = phase.k === "working";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <fieldset className="card flex flex-col gap-3" disabled={busy}>
        <div className="row">
          <div className="col">
            <label className="lbl">
              সাল
              <select className="in" name="year" defaultValue={thisYear}>
                {[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => (
                  <option key={y} value={y}>
                    {n(y)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              নির্বাচনের ধরন
              <select className="in" name="electionType" defaultValue="union_parishad">
                {ELECTION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {divisions.length > 0 && (
            <GeoSelect label="বিভাগ" name="divisionId" options={divisions} value={geo.division} onChange={(v) => pickGeo("division", v)} />
          )}
        </div>

        {divisions.length > 0 && (
          <div className="row">
            <GeoSelect label="জেলা" name="districtId" options={opts.district} value={geo.district} onChange={(v) => pickGeo("district", v)} />
            <GeoSelect label="উপজেলা" name="upazilaId" options={opts.upazila} value={geo.upazila} onChange={(v) => pickGeo("upazila", v)} />
            <GeoSelect label="ইউনিয়ন" name="unionId" options={opts.union} value={geo.union} onChange={(v) => pickGeo("union", v)} />
          </div>
        )}

        <label className="lbl">
          কেন্দ্রের নাম
          <input className="in" type="text" name="centerName" maxLength={120} />
        </label>

        <div className="row">
          <div className="col">
            <label className="lbl">
              ওয়ার্ড
              <select className="in" name="wardNo" defaultValue="1">
                {Array.from({ length: 99 }, (_, i) => i + 1).map((w) => (
                  <option key={w} value={w}>
                    {fmtDigits(String(w).padStart(2, "0"), digits)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              মহল্লা / ভোটার এলাকা
              <input className="in" type="text" name="areaName" maxLength={120} required />
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              ভোটার এলাকা নম্বর
              <input className="in" type="text" name="areaNo" maxLength={20} inputMode="numeric" />
            </label>
          </div>
          <div className="col">
            <label className="lbl">
              লিঙ্গ
              <select className="in" name="gender" defaultValue="male">
                <option value="male">পুরুষ</option>
                <option value="female">মহিলা</option>
              </select>
            </label>
          </div>
        </div>
      </fieldset>

      <div
        className="drop"
        style={dragOver ? { borderColor: "var(--color-primary)", background: "var(--color-primary-tint)" } : undefined}
        onDragOver={(e) => (e.preventDefault(), setDragOver(true))}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!busy) chooseFile(e.dataTransfer.files[0]);
        }}
      >
        {file ? (
          <span className="font-semibold text-ink">{file.name}</span>
        ) : (
          <>পিডিএফ ফাইল এখানে ছেড়ে দিন</>
        )}
        <br />
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => chooseFile(e.target.files?.[0])}
          disabled={busy}
        />
        <button type="button" className="btn o mt-3" onClick={() => inputRef.current?.click()} disabled={busy}>
          ফাইল বাছাই করুন
        </button>
        {fileError && (
          <p role="alert" className="mt-2 text-red-700">
            {fileError}
          </p>
        )}
      </div>

      {phase.k === "working" && (
        <div className="card flex flex-col gap-2" aria-live="polite">
          <div>{phase.step}</div>
          <div className="bar" role="progressbar" aria-valuenow={phase.pct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${phase.pct}%` }} />
          </div>
        </div>
      )}
      {phase.k === "error" && (
        <p role="alert" className="text-red-700">
          {phase.message}
        </p>
      )}

      <div>
        <button className="btn" type="submit" disabled={busy || !file}>
          আপলোড করে OCR শুরু করুন
        </button>
      </div>
    </form>
  );
}
