import { redirect } from "next/navigation";

// Google is the only way in, and the login's Google button also makes new accounts.
// Kept so Clerk's sign-up URL and old links still land somewhere.
export default function SignUpPage() {
  redirect("/sign-in");
}
