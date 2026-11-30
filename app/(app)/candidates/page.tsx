import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getCandidate, listCandidates } from "@/lib/data/candidates";
import { candidateIdSchema } from "@/lib/validation/candidates";
import { CandidateForm } from "./CandidateForm";

// Design: design/screens/04-candidates.html
// ?id=<uuid> edits that candidate, ?new=1 starts a blank one, otherwise the latest is shown.
export default async function CandidatesPage({ searchParams }: PageProps<"/candidates">) {
  const userId = await requireUserOrNotFound();
  const sp = await searchParams;
  const list = await listCandidates(userId);

  let selectedId: string | undefined;
  if (typeof sp.id === "string") {
    const id = candidateIdSchema.safeParse(sp.id);
    if (!id.success) notFound();
    selectedId = id.data;
  } else if (sp.new !== "1") {
    selectedId = list[0]?.id;
  }
  const candidate = selectedId ? await getCandidate(userId, selectedId) : undefined;
  if (selectedId && !candidate) notFound();

  return (
    <>
      <div>
        <h1>প্রার্থীর তথ্য সেটআপ</h1>
        <p className="sub">স্লিপে যা যা ছাপা হবে</p>
      </div>

      {list.length > 0 && (
        <nav aria-label="সংরক্ষিত প্রার্থী" className="flex flex-wrap items-center gap-2">
          {list.map((c) => (
            <Link
              key={c.id}
              href={`/candidates?id=${c.id}`}
              className={c.id === candidate?.id ? "chip on" : "chip"}
              aria-current={c.id === candidate?.id ? "page" : undefined}
            >
              {c.name} · {c.position}
            </Link>
          ))}
          <Link href="/candidates?new=1" className={candidate ? "chip" : "chip on"}>
            + নতুন প্রার্থী
          </Link>
        </nav>
      )}

      <CandidateForm key={candidate?.id ?? "new"} candidate={candidate ?? null} saved={typeof sp.saved === "string" ? sp.saved : undefined} />
    </>
  );
}
