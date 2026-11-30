"use server";

import { fill, staffMessages } from "@/lib/i18n/staff";
import { requestStaffLocale } from "@/lib/server/request-locale";
import { refresh, updateTag } from "next/cache";
import { SYNC_PATH } from "@/lib/admin/sections";
import { TAGS } from "@/lib/data/repo";
import { recordAudit } from "@/lib/server/audit";
import { requireAdminAction } from "@/lib/server/authz";
import { issueExportLink, parseSource, removeImportUrl, revokeExportLink, saveBookingRules, saveListingMapping, setImportUrl, setSetupTick } from "@/lib/server/channels/feeds";
import { orgFeed } from "@/lib/server/channels/conflicts";
import { syncFeed } from "@/lib/server/channels/sync";
import { db } from "@/lib/server/db";
import { AppError } from "@/lib/server/errors";
import { ID_RE } from "@/lib/server/schemas";

/**
 * Biens → a home → Plateformes (Lot 7), ADMIN only: every action checks the session, the role and double
 * authentification again and only touches the caller's organization (another organization's home: « introuvable »).
 * Rules, encryption and audit: lib/server/channels/feeds.ts; the read itself: lib/server/channels/sync.ts.
 */

/** The flash messages in the member's language (lib/i18n/staff `sync.act`), once the access check bound it. */
const T = () => staffMessages(requestStaffLocale()).sync.act;

export interface ChannelFormState {
  error?: string;
  message?: string;
  warning?: string;
}

const PATH = "/admin/biens";

function failure(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  throw e;
}

function checkIds(listingId: unknown) {
  if (typeof listingId !== "string" || !ID_RE.test(listingId)) throw new AppError(404, "NOT_FOUND", "Bien introuvable.");
}

export async function issueExportLinkAction(listingId: string, source: string): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    await issueExportLink(a, listingId, parseSource(source));
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: T().exportCreated };
}

export async function revokeExportLinkAction(listingId: string, source: string): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    await revokeExportLink(a, listingId, parseSource(source));
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: T().exportRevoked };
}

export async function setImportUrlAction(listingId: string, source: string, _prev: ChannelFormState, form: FormData): Promise<ChannelFormState> {
  let warning: string | null;
  let warningHost: string | null;
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    ({ warning, warningHost } = await setImportUrl(a, listingId, parseSource(source), String(form.get("url") ?? "")));
  } catch (e) {
    return failure(e);
  }
  refresh();
  // French keeps the server's wording (with its elision); other languages build it from the host.
  const locale = requestStaffLocale();
  if (warning && warningHost && locale !== "fr") warning = fill(T().hostWarning, { label: staffMessages(locale).sync.platform[parseSource(source)], host: warningHost });
  return { message: T().importSaved, ...(warning && { warning }) };
}

export async function removeImportUrlAction(listingId: string, source: string): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    await removeImportUrl(a, listingId, parseSource(source));
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: T().importRemoved };
}

export async function saveBookingRulesAction(listingId: string, _prev: ChannelFormState, form: FormData): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    const n = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return /^\d{1,2}$/.test(v) ? Number(v) : NaN;
    };
    await saveBookingRules(a, listingId, { preparationDays: n("preparationDays"), minNoticeDays: n("minNoticeDays") });
  } catch (e) {
    return failure(e);
  }
  updateTag(TAGS.availability);
  refresh();
  return { message: T().rulesSaved };
}

/** The platform's id and title of the home, to recognize its booking e-mails (lot 7b). */
export async function saveListingMappingAction(listingId: string, source: string, _prev: ChannelFormState, form: FormData): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    await saveListingMapping(a, listingId, parseSource(source), { platformListingId: String(form.get("platformListingId") ?? ""), platformListingName: String(form.get("platformListingName") ?? "") });
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: T().mappingSaved };
}

/** A step of the connection guide ticked or unticked by hand (lot 7b). */
export async function setSetupTickAction(listingId: string, source: string, step: string, done: boolean): Promise<ChannelFormState> {
  try {
    const a = await requireAdminAction(PATH);
    checkIds(listingId);
    await setSetupTick(a, listingId, parseSource(source), step, done === true);
  } catch (e) {
    return failure(e);
  }
  refresh();
  return { message: done ? T().ticked : T().unticked };
}

/** « Synchroniser maintenant »: reads the platform's link at once, under the same lock as the worker. */
export async function syncNowAction(listingId: string, source: string): Promise<ChannelFormState> {
  let text: string;
  try {
    const a = await requireAdminAction(SYNC_PATH);
    checkIds(listingId);
    const feed = await orgFeed(a.organizationId, listingId, parseSource(source));
    if (!feed?.importUrlEnc) throw new AppError(404, "NOT_FOUND", T().noImport);
    await db.$transaction((tx) =>
      recordAudit(tx, { organizationId: a.organizationId, actorId: a.user.id, action: "channel.sync_requested", targetType: "channel_feed", targetId: feed.id, details: { listingId, source } }),
    );
    const r = await syncFeed(feed.id, { trigger: "MANUAL", actorId: a.user.id });
    if (r.skipped) return { error: r.errorMessage ?? T().busy };
    if (r.outcome === "ERROR") {
      refresh();
      return { error: fill(T().readFailed, { error: r.errorMessage ?? "" }) };
    }
    text =
      r.outcome === "NOT_MODIFIED"
        ? T().notModified
        : fill(T().read, { events: r.eventsSeen, created: r.created, updated: r.updated, cancelled: r.cancelled, conflicts: r.conflicts });
  } catch (e) {
    return failure(e);
  }
  updateTag(TAGS.availability);
  refresh();
  return { message: text };
}
