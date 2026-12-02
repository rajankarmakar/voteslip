import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { SignUpForm } from "./SignUpForm";

// "নতুন অ্যাকাউন্ট খুলুন" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Signup): our own
// screen on Clerk's sign-up API. Google, or name, username, email and password, then the
// 6-digit email code.
export default async function SignUpPage() {
  const { userId } = await auth();
  if (userId) redirect("/");
  return <SignUpForm />;
}
