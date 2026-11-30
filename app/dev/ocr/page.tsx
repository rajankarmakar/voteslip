import { notFound } from "next/navigation";
import { connection } from "next/server";
import { OcrHarness } from "./OcrHarness";

// DEVELOPMENT ONLY: runs the browser OCR pipeline on a local PDF. Nothing is uploaded or saved.
export default async function DevOcrPage() {
  await connection();
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="main">
      <h1>OCR harness (dev only)</h1>
      <p className="sub">একটি পিডিএফ বাছাই করুন। ফাইল আপলোড বা সংরক্ষণ হয় না।</p>
      <OcrHarness />
    </main>
  );
}
