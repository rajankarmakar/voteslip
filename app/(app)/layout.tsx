import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { Sidebar } from "@/components/Sidebar";

// Signed-in shell. Each page and Server Action still calls requireUser() itself;
// this check only avoids rendering the shell for signed-out visitors.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  return (
    <div className="app">
      <Sidebar />
      <main className="main">{children}</main>
    </div>
  );
}
