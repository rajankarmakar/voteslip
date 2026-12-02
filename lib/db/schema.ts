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
  digits: text("digits", { enum: ["bn", "en"] }).notNull().default("bn"),
  ocrLang: text("ocr_lang", { enum: ["ben", "ben+eng"] }).notNull().default("ben"),
  retentionDays: integer("retention_days").notNull().default(90),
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

/** Pending image upload; removed once verified (migrations 0005, 0011). Only posters now. */
export const imageUploads = pgTable("image_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull(),
  kind: text("kind", { enum: ["poster"] }).notNull(),
  contentType: text("content_type", { enum: ["image/jpeg", "image/webp"] }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  r2Key: text("r2_key").notNull(),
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
