import { fmtDigits } from "@/lib/text";

/** "ওয়ার্ড-০১-তেতুইতলা-পুরুষ": a readable name for an export (also the print tab title). */
export function exportLabel(
  f: { ward: number | null; area: string | null; gender: "all" | "male" | "female" },
  digits: "bn" | "en",
): string {
  const parts = [
    f.ward != null ? `ওয়ার্ড-${fmtDigits(String(f.ward).padStart(2, "0"), digits)}` : "সব-ওয়ার্ড",
    f.area,
    f.gender === "male" ? "পুরুষ" : f.gender === "female" ? "মহিলা" : null,
  ];
  return parts.filter(Boolean).join("-");
}
