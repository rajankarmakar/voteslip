import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ipHash } from "@/lib/audit";
import { posterForCode } from "@/lib/data/lists";
import { allow } from "@/lib/ratelimit";
import { qrCodeSchema } from "@/lib/validation/slip";

// The slip's QR code opens this page. Public (no sign-in): it shows only the list's poster,
// never any voter or list detail. Unknown codes are a plain 404.
export const metadata: Metadata = {
  title: "পোস্টার",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Message({ text }: { text: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <p className="text-center text-xl font-semibold">{text}</p>
    </main>
  );
}

export default async function PosterPage({ params }: PageProps<"/p/[code]">) {
  const code = qrCodeSchema.safeParse((await params).code);
  if (!code.success) notFound();
  if (!(await allow("posterView", (await ipHash()) ?? "no-ip"))) {
    return <Message text="অনেকবার খোলা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" />;
  }

  const r = await posterForCode(code.data);
  if (!r.found) notFound();
  if (!r.posterUrl) return <Message text="এখন কোনো প্রিভিউ নেই" />;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-black">
      {/* Presigned GET (5 min) straight from storage; next/image would proxy through the server. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={r.posterUrl} alt="পোস্টার" className="max-h-dvh w-full max-w-3xl object-contain" />
    </main>
  );
}
