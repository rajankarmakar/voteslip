import { expect, test } from "bun:test";
import { sniff } from "./files";

const enc = (s: string) => new TextEncoder().encode(s);

test("detects allowed types by magic bytes", () => {
  expect(sniff(enc("%PDF-1.7\n"))).toBe("pdf");
  expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
  expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
  expect(sniff(enc("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
});

test("rejects everything else (spec §15 #6)", () => {
  expect(sniff(enc("hello, I am a text file named .pdf"))).toBeNull();
  expect(sniff(enc('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
  expect(sniff(enc("GIF89a"))).toBeNull();
  expect(sniff(enc("<html><script>"))).toBeNull();
  expect(sniff(enc(" %PDF-"))).toBeNull(); // must be at offset 0
  expect(sniff(new Uint8Array())).toBeNull();
});
