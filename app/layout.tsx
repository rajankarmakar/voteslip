import type { Metadata } from "next";
import { Baloo_Da_2, Hind_Siliguri } from "next/font/google";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { bnIN, enUS } from "@clerk/localizations";
import { getGuestLang, getUi } from "@/lib/i18n/server";
import "./globals.css";

// next/font self-hosts the font at build time: no runtime Google Fonts request.
const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

// Heavy rounded display face for the campaign poster (lib/poster). Self-hosted like the above.
const balooDa = Baloo_Da_2({
  variable: "--font-poster",
  subsets: ["bengali", "latin"],
  weight: ["600", "700", "800"],
  display: "block", // the poster must never print in a fallback font
});

// The slip's own face (the PDF prints in it too, lib/pdf/text): the slip text inputs and the
// on-screen slip previews. One weight; bold is drawn as in the PDF (lib/slips/text-style).
const kalpurush = localFont({
  variable: "--font-slip",
  src: "../assets/fonts/kalpurush.ttf",
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ভোটার স্লিপ জেনারেটর",
  description: "ভোটার তালিকা থেকে ভোটার স্লিপ তৈরি",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // A signed-in user's chosen language sets the page language and Clerk's own texts.
  const { userId } = await auth();
  const lang = userId ? (await getUi(userId)).lang : await getGuestLang();
  return (
    // `dynamic`: every page renders per request so the CSP nonce is applied
    // and no per-user HTML is ever statically cached (spec §6.4, §7).
    <ClerkProvider
      dynamic
      localization={lang === "en" ? enUS : bnIN}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      // No usage telemetry to Clerk (the CSP blocks clerk-telemetry.com anyway; this stops the console errors).
      telemetry={false}
      appearance={{ variables: { colorPrimary: "#0F6B4F", fontFamily: "var(--font-hind-siliguri)" } }}
    >
      <html lang={lang} className={`${hindSiliguri.variable} ${balooDa.variable} ${kalpurush.variable} h-full antialiased`}>
        <body className="min-h-full flex flex-col">{children}</body>
      </html>
    </ClerkProvider>
  );
}
