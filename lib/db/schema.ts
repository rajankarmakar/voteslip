// Drizzle schema for typed queries. Source of truth for DDL, RLS and grants is
// db/migrations/*.sql (hand-written). Keep both in sync.
import {
  bigint,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { SlipText } from "@/lib/pdf/slip";
import { DEFAULT_SLIP_TEXT } from "@/lib/validation/slip";

export const gender = pgEnum("gender", ["male", "female"]);
// "reviewed" is retired (migration 0012) but stays in the Postgres enum, which cannot drop values.
export const docStatus = pgEnum("doc_status", ["pending", "uploaded", "processing", "ocr_done", "reviewed", "failed"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export type PerPage = 4 | 6;

export const userSettings = pgTable("user_settings", {
  ownerId: text("owner_id").primaryKey(),
  digits: text("digits", { enum: ["bn", "en"] }).notNull().default("bn"),
  ocrLang: text("ocr_lang", { enum: ["ben", "ben+eng"] }).notNull().default("ben"),
  retentionDays: integer("retention_days").notNull().default(90),
  // Shared slip defaults (migration 0013); a new list copies them.
  slipLine1: text("slip_line1").notNull().default(DEFAULT_SLIP_TEXT.slipLine1),
  slipLine2: text("slip_line2").notNull().default(DEFAULT_SLIP_TEXT.slipLine2),
  slipFooter: text("slip_footer").notNull().default(DEFAULT_SLIP_TEXT.slipFooter),
  perPage: integer("per_page").$type<PerPage>().notNull().default(6),
  updatedAt: updatedAt(),
});

export const voterDocuments = pgTable("voter_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  year: integer("year"),
  electionType: text("election_type"),
  divisionId: integer("division_id"),
  districtId: integer("district_id"),
  upazilaId: integer("upazila_id"),
  unionId: integer("union_id"),
  wardNo: integer("ward_no"),
  areaName: text("area_name"),
  areaNo: text("area_no"),
  gender: gender("gender").notNull(),
  r2Key: text("r2_key").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  sha256: text("sha256"),
  fileName: text("file_name"),
  pageCount: integer("page_count"),
  expectedCount: integer("expected_count"),
  status: docStatus("status").notNull().default("pending"),
  /** Why a 'failed' list cannot be printed (Bangla, one line per problem). */
  problem: text("problem"),
  // Slip details (migration 0013): typed per list, never read from the voter list.
  centerName: text("center_name"),
  slipLine1: text("slip_line1").notNull().default(""),
  slipLine2: text("slip_line2").notNull().default(""),
  slipFooter: text("slip_footer").notNull().default(""),
  perPage: integer("per_page").$type<PerPage>().notNull().default(6),
  /** Verified poster image, shown on the QR page (never printed); the key never reaches the browser. */
  posterKey: text("poster_key"),
  /** Public QR address /p/<qrCode> (database-generated). */
  qrCode: text("qr_code").notNull().default(sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)`),
  createdAt: createdAt(),
});

/** Box position as fractions (0..1) of the rendered page. */
export type Bbox = { x: number; y: number; w: number; h: number };

export const voters = pgTable("voters", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  documentId: uuid("document_id").notNull(),
  /** From the box's position in the list (1, 2, 3 …). */
  serialNo: integer("serial_no").notNull(),
  /** The serial OCR read on the box: the order check only (null = unreadable). */
  readSerial: integer("read_serial"),
  pageNo: integer("page_no").notNull(),
  bbox: jsonb("bbox").$type<Bbox>().notNull(),
});

/** Pending poster upload for one list; removed once verified (migrations 0005, 0011, 0013). */
export const imageUploads = pgTable("image_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  documentId: uuid("document_id").notNull(),
  kind: text("kind", { enum: ["poster"] }).notNull(),
  contentType: text("content_type", { enum: ["image/jpeg", "image/webp"] }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  r2Key: text("r2_key").notNull(),
  createdAt: createdAt(),
});

/**
 * What a slip job prints (migration 0014): the list's details when it was asked for. The
 * poster is not printed (it is shown on the QR page), so it is not part of the spec.
 */
export type JobSpec = { perPage: PerPage; text: SlipText; qrUrl: string };
export type SlipJobStatus = "queued" | "done" | "failed";
export type SlipPartStatus = "queued" | "running" | "done" | "failed";

/** One list's slip PDFs (migration 0014): one job per list, split into parts. */
export const slipJobs = pgTable("slip_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  documentId: uuid("document_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  spec: jsonb("spec").$type<JobSpec>().notNull(),
  total: integer("total").notNull(),
  status: text("status").$type<SlipJobStatus>().notNull().default("queued"),
  error: text("error"),
  createdAt: createdAt(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const slipParts = pgTable("slip_parts", {
  jobId: uuid("job_id").notNull(),
  ownerId: text("owner_id").notNull(),
  part: integer("part").notNull(),
  start: integer("start").notNull(),
  count: integer("count").notNull(),
  status: text("status").$type<SlipPartStatus>().notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  r2Key: text("r2_key"),
  sizeBytes: integer("size_bytes"),
});

export const auditLog = pgTable("audit_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  ownerId: text("owner_id").notNull(),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  ipHash: text("ip_hash"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

// Global read-only reference tables (no owner_id, no RLS)
export const geoDivision = pgTable("geo_division", {
  id: integer("id").primaryKey(),
  nameBn: text("name_bn").notNull(),
  nameEn: text("name_en"),
});
export const geoDistrict = pgTable("geo_district", {
  id: integer("id").primaryKey(),
  divisionId: integer("division_id").notNull(),
  nameBn: text("name_bn").notNull(),
  nameEn: text("name_en"),
});
export const geoUpazila = pgTable("geo_upazila", {
  id: integer("id").primaryKey(),
  districtId: integer("district_id").notNull(),
  nameBn: text("name_bn").notNull(),
  nameEn: text("name_en"),
});
export const geoUnion = pgTable("geo_union", {
  id: integer("id").primaryKey(),
  upazilaId: integer("upazila_id").notNull(),
  nameBn: text("name_bn").notNull(),
  nameEn: text("name_en"),
});
