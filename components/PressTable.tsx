import type { PressSummary } from "@/lib/data/press";
import { fmtDigits, fmtNumber } from "@/lib/text";

/** Ward summary for the press report (screen and print). Server-safe, no hooks. */
export function PressTable({ summary, digits, paper }: { summary: PressSummary; digits: "bn" | "en"; paper: "A4" | "A3" }) {
  const n = (v: number) => fmtNumber(v, digits);
  return (
    <table className="press-table">
      <thead>
        <tr>
          <th>ওয়ার্ড</th>
          <th>পুরুষ</th>
          <th>মহিলা</th>
          <th>মোট</th>
          <th>{paper === "A3" ? "শিট (A3)" : "পাতা (A4)"}</th>
        </tr>
      </thead>
      <tbody>
        {summary.rows.map((r) => (
          <tr key={r.ward ?? "none"}>
            <td>{r.ward == null ? "—" : fmtDigits(String(r.ward).padStart(2, "0"), digits)}</td>
            <td>{n(r.male)}</td>
            <td>{n(r.female)}</td>
            <td>{n(r.total)}</td>
            <td>{n(r.pages)}</td>
          </tr>
        ))}
      </tbody>
      {summary.rows.length > 1 && (
        <tfoot>
          <tr>
            <th>মোট</th>
            <th>{n(summary.totals.male)}</th>
            <th>{n(summary.totals.female)}</th>
            <th>{n(summary.totals.total)}</th>
            <th>{n(summary.totals.pages)}</th>
          </tr>
        </tfoot>
      )}
    </table>
  );
}
