import type { Metadata } from "next";
import { Hind_Siliguri } from "next/font/google";
import "./globals.css";

// next/font self-hosts the font at build time: no runtime Google Fonts request.
const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "ভোটার স্লিপ জেনারেটর",
  description: "ভোটার তালিকা থেকে ভোটার স্লিপ তৈরি",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="bn" className={`${hindSiliguri.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
