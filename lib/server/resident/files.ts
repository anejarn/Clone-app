import "server-only";
import { randomBytes } from "node:crypto";
import type { ResidentFileKind } from "@/lib/generated/prisma/enums";
import { fileStorage } from "@/lib/storage";
import { checkPhoto, IMAGE_EXTENSION } from "@/lib/storage/images";
import { db } from "../db";
import { AppError } from "../errors";

/**
 * Photos of residents' requests (V2-6): JPEG, PNG or WebP (type read from the bytes), 5 MB at most, under
 * residents/<organizationId>/<requestId>/<random>.<ext>. Written to the store before the transaction that records them,
 * removed again if it fails. Served to the staff by /media (residentFileAccess), to the resident of the request and to
 * the partner of the job by their portals' routes (lib/server/resident/views.ts decides).
 */

export const MAX_REQUEST_PHOTOS = 6;

export interface StoredResidentFile {
  fileKey: string;
  contentType: string;
  sizeBytes: number;
}

export async function putResidentPhoto(organizationId: string, requestId: string, bytes: Uint8Array): Promise<StoredResidentFile> {
  const check = checkPhoto(bytes);
  if (!check.ok) throw new AppError(422, "INVALID_FILE", check.message);
  const fileKey = `residents/${organizationId}/${requestId}/${randomBytes(16).toString("hex")}.${IMAGE_EXTENSION[check.type]}`;
  await fileStorage().put(fileKey, bytes, check.type);
  return { fileKey, contentType: check.type, sizeBytes: bytes.byteLength };
}

export async function dropResidentFiles(keys: readonly string[]): Promise<void> {
  for (const k of keys) await fileStorage().delete(k).catch(() => {});
}

/** Stores photos and returns their rows' data (for createMany); the caller drops the keys if its transaction fails. */
export async function storePhotos(organizationId: string, requestId: string, photos: readonly Uint8Array[], kind: ResidentFileKind, uploadedById: string | null) {
  if (photos.length > MAX_REQUEST_PHOTOS) throw new AppError(422, "TOO_MANY_PHOTOS", `${MAX_REQUEST_PHOTOS} photos au maximum.`);
  const stored: StoredResidentFile[] = [];
  try {
    for (const p of photos) stored.push(await putResidentPhoto(organizationId, requestId, p));
  } catch (e) {
    await dropResidentFiles(stored.map((s) => s.fileKey));
    throw e;
  }
  return stored.map((s) => ({ organizationId, requestId, kind, uploadedById, ...s }));
}

/** The organization of a resident's photo (for app/media: the organization's staff), or null. */
export async function residentFileAccess(fileKey: string): Promise<{ organizationId: string } | null> {
  return db.residentFile.findUnique({ where: { fileKey }, select: { organizationId: true } });
}
