import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";

// Signed-in shell: one header (approved design, board Main) over the page. Each page and
// Server Action still calls requireUser() itself; this check only avoids rendering the shell
// for signed-out visitors.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e2dc] bg-white px-[clamp(16px,4vw,40px)] py-3">
        <Link href="/" className="text-xl font-bold text-[var(--color-ink)] no-underline">
          ভোটার স্লিপ
        </Link>
        <nav aria-label="প্রধান মেনু" className="flex items-center gap-5">
          <Link href="/settings" className="text-[15px]">
            সেটিংস
          </Link>
          <UserButton />
        </nav>
      </header>
      <main className="main mx-auto max-w-[1200px] px-[clamp(16px,4vw,40px)] pb-12 pt-7">{children}</main>
    </div>
  );
}
