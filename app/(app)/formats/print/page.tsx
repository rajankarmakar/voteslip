import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Poster } from "@/components/Poster";
import { PosterJpgButton } from "@/components/PosterJpgButton";
import { PrintButton } from "@/components/PrintButton";
import { requireUserOrNotFound } from "@/lib/auth";
import { getPosterCandidate } from "@/lib/data/designs";
import { getFormat } from "@/lib/data/formats";
import { formatIdSchema } from "@/lib/validation/formats";

export const metadata: Metadata = { title: "পোস্টার" };

/** Full-page poster: the same <Poster> as the format preview and the slips, at A4 width. */
export default async function PosterPrintPage({ searchParams }: PageProps<"/formats/print">) {
  const userId = await requireUserOrNotFound();
  const id = formatIdSchema.safeParse((await searchParams).id);
  if (!id.success) notFound();
  const [format, candidate] = await Promise.all([getFormat(userId, id.data), getPosterCandidate(userId)]);
  if (!format) notFound(); // another user's format looks exactly like an unknown id

  return (
    <>
      <div className="no-print flex flex-col gap-4">
        <Link href={`/formats?id=${format.id}`} className="text-primary underline">
          ← ফরম্যাট সেটআপ
        </Link>
        <div className="card flex flex-wrap items-end gap-6">
          <PosterJpgButton targetId="poster-sheet" name={format.name} />
        </div>
        <div className="card flex flex-wrap items-center gap-4">
          <PrintButton />
          <p className="sub text-[13px]">প্রিন্ট উইন্ডোতে গন্তব্য &quot;Save as PDF&quot;, কাগজ A4, মার্জিন &quot;None&quot;। পোস্টারের ধূসর রং সবসময় ছাপা হয়।</p>
        </div>
      </div>
      <div className="print-sheets">
        <section id="poster-sheet" className="vs-page poster-sheet">
          <Poster
            texts={format}
            name={candidate?.name ?? null}
            photoUrl={candidate?.photoUrl ?? null}
            symbolUrl={candidate?.symbolUrl ?? null}
            uid="sheet"
          />
        </section>
      </div>
    </>
  );
}
