import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { ContinueForm } from "./ContinueForm";

// Back from Google with a new account that still needs a username (Clerk requires one).
export default async function SignUpContinuePage() {
  const { userId } = await auth();
  if (userId) redirect("/");
  return <ContinueForm />;
}
