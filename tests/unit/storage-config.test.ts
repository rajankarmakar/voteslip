import { describe, expect, test } from "bun:test";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { corsRules, storageConfig, storageOrigin, type StorageConfig } from "@/lib/storage-config";

const RAILWAY = {
  BUCKET: "voteslip-abc123xyz",
  ACCESS_KEY_ID: "tid_test",
  SECRET_ACCESS_KEY: "tsec_test",
  ENDPOINT: "https://t3.storageapi.dev",
  REGION: "auto",
};
const LOCAL = { R2_ENDPOINT: "http://127.0.0.1:9100", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "voteslip" };

function presign(cfg: StorageConfig, cmd: "get" | "put") {
  const c = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.pathStyle,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  const input = { Bucket: cfg.bucket, Key: "u/user_1/pdf/x" };
  return getSignedUrl(c, cmd === "get" ? new GetObjectCommand(input) : new PutObjectCommand(input), { expiresIn: 60 });
}

describe("storageConfig", () => {
  test("Railway Bucket variables: virtual-hosted", () => {
    const cfg = storageConfig(RAILWAY)!;
    expect(cfg).toMatchObject({ provider: "railway", bucket: "voteslip-abc123xyz", pathStyle: false, region: "auto" });
    expect(storageOrigin(cfg)).toBe("https://voteslip-abc123xyz.t3.storageapi.dev");
  });

  test("older path-style Railway bucket", () => {
    const cfg = storageConfig({ ...RAILWAY, STORAGE_PATH_STYLE: "true" })!;
    expect(storageOrigin(cfg)).toBe("https://t3.storageapi.dev");
  });

  test("local / R2 unchanged: path-style, R2 wins over Railway", () => {
    expect(storageConfig({ ...LOCAL, ...RAILWAY })).toMatchObject({ provider: "r2", pathStyle: true, bucket: "voteslip" });
    expect(storageOrigin(storageConfig(LOCAL))).toBe("http://127.0.0.1:9100");
    const r2 = storageConfig({ R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "b" });
    expect(storageOrigin(r2)).toBe("https://acc.r2.cloudflarestorage.com");
  });

  test("incomplete config is null, never a half-configured client", () => {
    expect(storageConfig({})).toBeNull();
    expect(storageConfig({ ...LOCAL, R2_BUCKET: undefined })).toBeNull();
    expect(storageConfig({ ...RAILWAY, SECRET_ACCESS_KEY: undefined })).toBeNull();
    expect(storageOrigin(null)).toBeNull();
  });

  test("presigned URLs go to exactly the origin the CSP allows", async () => {
    for (const env of [RAILWAY, LOCAL, { ...RAILWAY, STORAGE_PATH_STYLE: "true" }]) {
      const cfg = storageConfig(env)!;
      for (const cmd of ["get", "put"] as const) {
        expect(new URL(await presign(cfg, cmd)).origin).toBe(storageOrigin(cfg)!);
      }
    }
  });

  test("CORS: app origin only, GET/PUT, content-type", () => {
    expect(corsRules("https://voteslip-production.up.railway.app/")).toEqual([
      {
        AllowedOrigins: ["https://voteslip-production.up.railway.app"],
        AllowedMethods: ["GET", "PUT"],
        AllowedHeaders: ["content-type"],
        ExposeHeaders: ["ETag"],
        MaxAgeSeconds: 600,
      },
    ]);
  });
});
