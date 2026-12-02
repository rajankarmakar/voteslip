import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { SignInForm } from "./SignInForm";

// "লগইন করুন" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Login): our own screen on
// Clerk's sign-in API. Google, or a username/email and password; nothing else.
export default async function SignInPage() {
  const { userId } = await auth();
  if (userId) redirect("/");
  return <SignInForm />;
}
