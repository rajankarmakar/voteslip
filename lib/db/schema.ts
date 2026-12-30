// Drizzle schema for typed queries. Source of truth for DDL, RLS and grants is
// db/migrations/*.sql (hand-written). Keep both in sync.
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { SlipDesign, SlipText } from "@/lib/pdf/slip";
import type { Orientation } from "@/lib/slips/sheet";
import type { StyleBook, TextStyles } from "@/lib/slips/text-style";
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
  /** Remembered slip text sizes and weights (migration 0025, lib/slips/text-style); a new list copies them. */
  textStyle: jsonb("text_style").$type<StyleBook>().notNull().default({}),
  // Profile and app language (migration 0017). The login email stays in Clerk.
  fullName: text("full_name"),
  phone: text("phone"),
  address: text("address"),
  uiLang: text("ui_lang", { enum: ["bn", "en"] }).notNull().default("bn"),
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
  /** The voter-list PDF in the gallery (migration 0016), shared with other lists made from it. */
  fileId: uuid("file_id").notNull(),
  /** The list's name: the PDF's file name when the list was made. */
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
  /** This list's slip text sizes and weights (migration 0025); {} = the defaults. */
  textStyle: jsonb("text_style").$type<StyleBook>().notNull().default({}),
  /** Slip design (migration 0018). */
  design: text("design").$type<SlipDesign>().notNull().default("classic"),
  /** The printed sheet's orientation (migration 0020, lib/slips/sheet). */
  orientation: text("orientation").$type<Orientation>().notNull().default("landscape"),
  /**
   * Picture in the gallery: shown on the QR page, and printed as the banner of the 'banner'
   * design (never on 'classic' slips); null = none.
   */
  posterFileId: uuid("poster_file_id"),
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
  /** A "মাইগ্রেট হয়েছে" box: kept for the order check while scanning, dropped when it passes. */
  migrated: boolean("migrated").notNull().default(false),
});

export type FileKind = "pdf" | "image";

/**
 * The gallery (migration 0016): every stored voter-list PDF and poster image, stored once and
 * shared by the lists that use it. `pending` until the server has checked the stored bytes.
 * The storage key never reaches the browser.
 */
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  kind: text("kind").$type<FileKind>().notNull(),
  status: text("status").$type<"pending" | "ready">().notNull().default("pending"),
  r2Key: text("r2_key").notNull(),
  contentType: text("content_type").$type<"application/pdf" | "image/jpeg">().notNull(),
  /** null only for posters moved in by 0016, whose size was never stored */
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  /** Computed by the server from the stored bytes; null while pending. */
  sha256: text("sha256"),
  fileName: text("file_name"),
  createdAt: createdAt(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What a slip job prints (migration 0014): the list's details when it was asked for. A classic
 * slip never prints the poster; the banner design (0018) prints it, so its storage key is part
 * of that spec. Jobs from before 0018 have no `design` (classic).
 */
export type JobSpec = {
  perPage: PerPage;
  text: SlipText;
  qrUrl: string;
  design?: SlipDesign;
  /** banner only: the picture to print, or null for the text banner */
  pictureKey?: string | null;
  /** Absent (jobs from before 0020): the design's old fixed orientation. */
  orientation?: Orientation;
  /** Sizes and weights that differ from the layout's defaults (0025); absent = defaults. */
  style?: Partial<TextStyles>;
};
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

// ---- Subscriptions (migration 0021). The super_admin table is owner-only: the app never
// reads it, it asks is_super_admin() (lib/admin). The voter tables give the admin no access.

export const PLANS = ["6m", "12m"] as const;
export type Plan = (typeof PLANS)[number];
export const PAYMENT_METHODS = ["cash", "bkash", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const ACCOUNT_EVENT_KINDS = [
  "joined",
  "activated",
  "renewed",
  "cancelled",
  "expired",
  "reminder_7d",
  "reminder_1d",
  "suspended",
  "unsuspended",
] as const;
export type AccountEventKind = (typeof ACCOUNT_EVENT_KINDS)[number];

/** One paid period; a renewal is a new row. Never deleted: it is the payment history. */
export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  plan: text("plan").$type<Plan>().notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  amountBdt: integer("amount_bdt").notNull(),
  method: text("method").$type<PaymentMethod>().notNull(),
  /** bKash TrxID, bank reference or receipt number: optional */
  reference: text("reference"),
  note: text("note"),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelledBy: text("cancelled_by"),
});

/** Absent row = active. Only the admin writes it. */
export const accountStatus = pgTable("account_status", {
  ownerId: text("owner_id").primaryKey(),
  suspended: boolean("suspended").notNull().default(false),
  reason: text("reason"),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by").notNull(),
});

/** One row per PDF counted against the free plan (a list generated, not reused). */
export const pdfUsage = pgTable("pdf_usage", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  ownerId: text("owner_id").notNull(),
  documentId: uuid("document_id").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/** The account timeline the user and the admin both see. */
export const accountEvents = pgTable("account_events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  ownerId: text("owner_id").notNull(),
  kind: text("kind").$type<AccountEventKind>().notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  subscriptionId: uuid("subscription_id"),
  detail: jsonb("detail").$type<Record<string, string | number | null>>().notNull().default({}),
  /** the admin who did it; null = the system */
  createdBy: text("created_by"),
});

/** Each save of app_settings: what changed, { field: [old, new] } (migration 0023). */
export const appSettingsHistory = pgTable("app_settings_history", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  changedBy: text("changed_by").notNull(),
  changes: jsonb("changes").$type<Record<string, [string | number | null, string | number | null]>>().notNull(),
});

/** One row: prices and payment numbers for the Upgrade page (null = not set yet). */
export const appSettings = pgTable("app_settings", {
  singleton: boolean("singleton").primaryKey().default(true),
  price6mBdt: integer("price_6m_bdt"),
  price12mBdt: integer("price_12m_bdt"),
  bkashNumber: text("bkash_number"),
  contactPhone: text("contact_phone"),
  paymentNote: text("payment_note"),
  freePdfsPerMonth: integer("free_pdfs_per_month").notNull().default(3),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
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
