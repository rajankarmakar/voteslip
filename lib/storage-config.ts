// Which S3-compatible storage to use. Shared by lib/r2.ts, proxy.ts (CSP) and the launcher,
// so no "server-only" here (it only reads env; it never returns secrets to a client).
//
//  - Cloudflare R2 / local S3: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and
//    R2_ENDPOINT (local) or R2_ACCOUNT_ID. Path-style URLs.
//  - Railway Bucket: its own variables, referenced into the web service as-is:
//    BUCKET, ACCESS_KEY_ID, SECRET_ACCESS_KEY, ENDPOINT, REGION. Virtual-hosted URLs
//    (https://<bucket>.<endpoint host>); STORAGE_PATH_STYLE=true for older path-style buckets.
// R2 wins when both are set.

type Env = Record<string, string | undefined>;

export type StorageConfig = {
  provider: "r2" | "railway";
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;
};

export function storageConfig(env: Env = process.env): StorageConfig | null {
  if (env.R2_ACCESS_KEY_ID || env.R2_ENDPOINT || env.R2_ACCOUNT_ID) {
    const endpoint = env.R2_ENDPOINT || (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
    if (!endpoint || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return null;
    return {
      provider: "r2",
      endpoint,
      region: "auto",
      bucket: env.R2_BUCKET,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      pathStyle: true, // works for both R2 and the local S3 stand-in
    };
  }
  if (env.ENDPOINT && env.BUCKET && env.ACCESS_KEY_ID && env.SECRET_ACCESS_KEY) {
    return {
      provider: "railway",
      endpoint: env.ENDPOINT,
      region: env.REGION || "auto",
      bucket: env.BUCKET,
      accessKeyId: env.ACCESS_KEY_ID,
      secretAccessKey: env.SECRET_ACCESS_KEY,
      pathStyle: env.STORAGE_PATH_STYLE === "true",
    };
  }
  return null;
}

/** Origin the browser talks to for presigned URLs (for CSP connect-src / img-src). */
export function storageOrigin(cfg: StorageConfig | null): string | null {
  if (!cfg) return null;
  try {
    const u = new URL(cfg.endpoint);
    return cfg.pathStyle ? u.origin : `${u.protocol}//${cfg.bucket}.${u.host}`;
  } catch {
    return null;
  }
}

/** The one CORS rule the bucket needs: presigned GET/PUT from the app origin only (spec §14.1). */
export function corsRules(appOrigin: string) {
  return [
    {
      AllowedOrigins: [new URL(appOrigin).origin],
      AllowedMethods: ["GET", "PUT"],
      AllowedHeaders: ["content-type"],
      ExposeHeaders: ["ETag"],
      MaxAgeSeconds: 600,
    },
  ];
}
