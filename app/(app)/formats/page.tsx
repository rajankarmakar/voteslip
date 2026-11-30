import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserOrNotFound } from "@/lib/auth";
import { getFormat, listFormats } from "@/lib/data/formats";
import { formatIdSchema } from "@/lib/validation/formats";
import { FormatForm } from "./FormatForm";

// Design: design/screens/10-formats.html
// ?id=<uuid> edits that format, ?new=1 starts a blank one, otherwise the latest is shown.
export default async function FormatsPage({ searchParams }: PageProps<"/formats">) {
  const userId = await requireUserOrNotFound();
  const sp = await searchParams;
  const list = await listFormats(userId);

  let selectedId: string | undefined;
  if (typeof sp.id === "string") {
    const id = formatIdSchema.safeParse(sp.id);
    if (!id.success) notFound();
    selectedId = id.data;
  } else if (sp.new !== "1") {
    selectedId = list[0]?.id;
  }
  const format = selectedId ? await getFormat(userId, selectedId) : undefined;
  if (selectedId && !format) notFound();

  return (
    <>
      <div>
        <h1>ফরম্যাট সেটআপ</h1>
        <p className="sub">স্লিপের হেডার, বডি ও ফুটারের লেখা ঠিক করুন</p>
      </div>

      {list.length > 0 && (
        <nav aria-label="সংরক্ষিত ফরম্যাট" className="flex flex-wrap items-center gap-2">
          {list.map((f) => (
            <Link
              key={f.id}
              href={`/formats?id=${f.id}`}
              className={f.id === format?.id ? "chip on" : "chip"}
              aria-current={f.id === format?.id ? "page" : undefined}
            >
              {f.name}
              {!f.isActive && <span className="sub"> (নিষ্ক্রিয়)</span>}
            </Link>
          ))}
          <Link href="/formats?new=1" className={format ? "chip" : "chip on"}>
            + নতুন ফরম্যাট
          </Link>
        </nav>
      )}

      <FormatForm key={format?.id ?? "new"} format={format ?? null} saved={sp.saved === "1"} />
    </>
  );
}
