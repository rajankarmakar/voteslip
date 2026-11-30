import type { Metadata } from "next";
import { Baloo_Da_2, Hind_Siliguri } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { bnIN } from "@clerk/localizations";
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

export const metadata: Metadata = {
  title: "ভোটার স্লিপ জেনারেটর",
  description: "ভোটার তালিকা থেকে ভোটার স্লিপ তৈরি",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // `dynamic`: every page renders per request so the CSP nonce is applied
    // and no per-user HTML is ever statically cached (spec §6.4, §7).
    <ClerkProvider
      dynamic
      localization={bnIN}
      signInUrl="/sign-in"
      appearance={{ variables: { colorPrimary: "#0F6B4F", fontFamily: "var(--font-hind-siliguri)" } }}
    >
      <html lang="bn" className={`${hindSiliguri.variable} ${balooDa.variable} h-full antialiased`}>
        <body className="min-h-full flex flex-col">{children}</body>
      </html>
    </ClerkProvider>
  );
}
