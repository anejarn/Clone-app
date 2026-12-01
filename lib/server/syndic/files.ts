import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { CoproFileKind } from "@/lib/generated/prisma/enums";
import { fileStorage } from "@/lib/storage";
import { MAX_PHOTO_BYTES } from "@/lib/storage/images";
import { db } from "../db";
import { AppError } from "../errors";
import { sniffReceiptType, type ReceiptType } from "../finance/expenses";
import type { CoownerViewer } from "./coowner";

/**
 * Files of a copropriété (V2-5): supplier invoices (scanned PDF or photo), ticket photos, assembly documents. PDF,
 * JPEG, PNG or WebP (type read from the bytes), 5 MB at most, stored by lib/storage under
 * syndic/<organizationId>/<coproprieteId>/<random>.<ext> with their SHA-256 (checked again when read). Served to the
 * organization's associés (app/admin/syndic/fichiers/[id]) — an agent only the photos of a ticket assigned to them —
 * and to the copropriété's copropriétaires (app/copropriete/[id]/fichiers/[fileId]); 404 to anyone else.
 */

export const MAX_COPRO_FILE_BYTES = MAX_PHOTO_BYTES;
const EXTENSION: Record<ReceiptType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export function checkCoproFile(bytes: Uint8Array, imagesOnly = false): ReceiptType {
  if (bytes.byteLength === 0) throw new AppError(422, "INVALID_FILE", "Le fichier est vide.");
  if (bytes.byteLength > MAX_COPRO_FILE_BYTES) throw new AppError(422, "INVALID_FILE", `Fichier trop lourd : ${MAX_COPRO_FILE_BYTES / 1024 / 1024} Mo au maximum.`);
  const type = sniffReceiptType(bytes);
  if (!type || (imagesOnly && type === "application/pdf")) throw new AppError(422, "INVALID_FILE", imagesOnly ? "Format non accepté : photo (JPEG, PNG, WebP)." : "Format non accepté : PDF ou photo (JPEG, PNG, WebP).");
  return type;
}

export interface StoredCoproFile {
  fileKey: string;
  contentType: ReceiptType;
  sizeBytes: number;
  sha256: string;
}

/** Puts the bytes in the store (before the transaction that records them; delete the key if it fails). */
export async function putCoproFile(organizationId: string, coproprieteId: string, bytes: Uint8Array, imagesOnly = false): Promise<StoredCoproFile> {
  const type = checkCoproFile(bytes, imagesOnly);
  const fileKey = `syndic/${organizationId}/${coproprieteId}/${randomBytes(16).toString("hex")}.${EXTENSION[type]}`;
  await fileStorage().put(fileKey, bytes, type);
  return { fileKey, contentType: type, sizeBytes: bytes.byteLength, sha256: sha256(bytes) };
}

export async function dropCoproFile(key: string): Promise<void> {
  await fileStorage().delete(key).catch(() => {});
}

export interface FileViewer {
  organizationId: string;
  /** Staff: ADMIN sees every file; AGENT only photos of the tickets assigned to them. */
  staff?: { userId: string; role: "ADMIN" | "AGENT" };
  /** A copropriétaire: the files of their copropriétés. */
  coowner?: CoownerViewer;
}

/** The file for a viewer allowed to see it; null otherwise (404, never telling whether it exists). */
export async function readCoproFile(viewer: FileViewer, fileId: string, coproprieteId?: string): Promise<{ bytes: Uint8Array; contentType: string; filename: string; kind: CoproFileKind } | null> {
  if (typeof fileId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(fileId)) return null;
  const f = await db.coproFile.findFirst({
    where: { id: fileId, organizationId: viewer.organizationId, ...(coproprieteId && { coproprieteId }) },
    select: { coproprieteId: true, kind: true, title: true, fileKey: true, contentType: true, sha256: true, ticket: { select: { assigneeId: true } } },
  });
  if (!f) return null;
  if (viewer.staff) {
    if (viewer.staff.role !== "ADMIN" && !(f.kind === "TICKET_PHOTO" && f.ticket?.assigneeId === viewer.staff.userId)) return null;
  } else if (viewer.coowner) {
    const member = await db.coproOwner.count({ where: { userId: viewer.coowner.userId, organizationId: viewer.organizationId, coproprieteId: f.coproprieteId } });
    if (!member) return null;
  } else return null;
  const file = await fileStorage().get(f.fileKey);
  if (!file) throw new Error(`copro file missing: ${fileId}`);
  if (sha256(file.bytes) !== f.sha256) throw new Error(`copro file altered: ${fileId}`);
  const ext = f.fileKey.slice(f.fileKey.lastIndexOf(".") + 1);
  const base = f.title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "document";
  return { bytes: file.bytes, contentType: f.contentType, filename: `${base}.${ext}`, kind: f.kind };
}
