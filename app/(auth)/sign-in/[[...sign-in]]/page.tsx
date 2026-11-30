import { SignIn } from "@clerk/nextjs";

// Design: design/screens/07-login.html. Username/password replaced by Google via Clerk (spec §2).
export default function SignInPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="flex w-full max-w-[400px] flex-col items-center gap-4">
        <h1 className="text-2xl font-bold text-primary">ভোটার স্লিপ</h1>
        <p className="text-ink/70">চালিয়ে যেতে Google অ্যাকাউন্ট দিয়ে লগইন করুন</p>
        <SignIn
          routing="path"
          path="/sign-in"
          fallbackRedirectUrl="/dashboard"
          withSignUp={false}
        />
      </div>
    </main>
  );
}
