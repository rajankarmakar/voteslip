// Drizzle schema for typed queries. Source of truth for DDL, RLS and grants is
// db/migrations/*.sql (hand-written). Keep both in sync.
import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const gender = pgEnum("gender", ["male", "female"]);
export const docStatus = pgEnum("doc_status", ["pending", "uploaded", "processing", "ocr_done", "reviewed"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const userSettings = pgTable("user_settings", {
  ownerId: text("owner_id").primaryKey(),
  serialMode: text("serial_mode", { enum: ["list_order", "restart_1", "custom_start"] }).notNull().default("list_order"),
  serialStart: integer("serial_start").notNull().default(1),
  digits: text("digits", { enum: ["bn", "en"] }).notNull().default("bn"),
  paper: text("paper", { enum: ["A4", "A3"] }).notNull().default("A4"),
  defaultLayout: text("default_layout", {
    enum: ["four_per_page", "six_per_page", "portrait", "landscape", "no_poster"],
  })
    .notNull()
    .default("four_per_page"),
  ocrLang: text("ocr_lang", { enum: ["ben", "ben+eng"] }).notNull().default("ben"),
  retentionDays: integer("retention_days").notNull().default(90),
  slipCandidateId: uuid("slip_candidate_id"),
  slipFormatId: uuid("slip_format_id"),
  updatedAt: updatedAt(),
});

export const companyProfile = pgTable("company_profile", {
  ownerId: text("owner_id").primaryKey(),
  name: text("name"),
  address: text("address"),
  mobile: text("mobile"),
  logoKey: text("logo_key"),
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
  createdAt: createdAt(),
});

/** Box position as fractions (0..1) of the rendered page. */
export type Bbox = { x: number; y: number; w: number; h: number };

export const voters = pgTable("voters", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  documentId: uuid("document_id").notNull(),
  serialNo: integer("serial_no").notNull(),
  name: text("name"),
  voterNo: text("voter_no"),
  father: text("father"),
  mother: text("mother"),
  profession: text("profession"),
  dob: date("dob"),
  address: text("address"),
  pageNo: integer("page_no").notNull(),
  bbox: jsonb("bbox").$type<Bbox>().notNull(),
  ocrConfidence: real("ocr_confidence"),
  needsReview: boolean("needs_review").notNull().default(false),
  reviewed: boolean("reviewed").notNull().default(false),
  reviewReasons: text("review_reasons").array().notNull().default([]),
});

export const candidates = pgTable("candidates", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  position: text("position").notNull(),
  name: text("name").notNull(),
  symbolName: text("symbol_name"),
  slogan: text("slogan"),
  electionDate: date("election_date"),
  photoKey: text("photo_key"),
  symbolKey: text("symbol_key"),
  logoKey: text("logo_key"),
  createdAt: createdAt(),
});

/** Pending candidate image upload; removed once verified (migration 0005). */
export const imageUploads = pgTable("image_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  candidateId: uuid("candidate_id"), // null for a company logo (migration 0008)
  kind: text("kind", { enum: ["photo", "symbol", "logo"] }).notNull(),
  contentType: text("content_type", { enum: ["image/jpeg", "image/webp"] }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  r2Key: text("r2_key").notNull(),
  createdAt: createdAt(),
});

export const slipFormats = pgTable("slip_formats", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  // Campaign poster texts (migration 0009, lib/poster/fields.ts)
  line1: text("line1"),
  line2: text("line2"),
  postTitle: text("post_title"),
  candidacy: text("candidacy"),
  slogan: text("slogan"),
  symbolLeft: text("symbol_left"),
  symbolRight: text("symbol_right"),
  badge: text("badge"),
  callToAction: text("call_to_action"),
  footer: text("footer"),
  imageColor: text("image_color", { enum: ["bw", "color"] }).notNull().default("bw"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const exportLog = pgTable("export_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  filters: jsonb("filters").notNull(),
  layout: text("layout").notNull(),
  voterCount: integer("voter_count").notNull(),
  createdAt: createdAt(),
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
