import type { DbQueryable } from "./database.js";

interface MobileReleaseRow extends Record<string, unknown> {
  version: string;
  build_number: number;
  download_url: string | null;
  required: boolean;
  release_notes: string;
  updated_at: string | Date;
}

export async function getMobileRelease(database: DbQueryable) {
  const result = await database.query<MobileReleaseRow>(
    `SELECT version, build_number, download_url, required, release_notes, updated_at
     FROM mobile_release WHERE singleton = true`,
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    version: String(row.version),
    buildNumber: Number(row.build_number),
    downloadUrl: row.download_url === null ? null : String(row.download_url),
    required: Boolean(row.required),
    releaseNotes: String(row.release_notes),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
