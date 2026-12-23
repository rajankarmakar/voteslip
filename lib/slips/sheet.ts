// The printed sheet's orientation (migration 0020), shared by both designs. Pure: browser-safe.
//
// Every list prints on A4, portrait or landscape, whatever its design and slips per page.
// Lists made before 0020 have the orientation their design always used: the banner design at
// 4 per page was portrait, everything else landscape. Those keep their PDFs (lib/data/slips
// fingerprints the orientation only when it differs from that).

export const ORIENTATIONS = ["landscape", "portrait"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

/** The orientation a list printed in before it could be chosen. */
export function legacyOrientation(design: "classic" | "banner" | undefined, perPage: 4 | 6): Orientation {
  return design === "banner" && perPage === 4 ? "portrait" : "landscape";
}

/** A4 in points, either way up. */
export const A4_LANDSCAPE = { w: 841.89, h: 595.28 } as const;
export const A4_PORTRAIT = { w: 595.28, h: 841.89 } as const;

export function a4(orientation: Orientation): { w: number; h: number } {
  return orientation === "portrait" ? A4_PORTRAIT : A4_LANDSCAPE;
}

/** Points to whole millimetres. */
export const ptToMm = (pt: number): number => Math.round((pt * 25.4) / 72);
