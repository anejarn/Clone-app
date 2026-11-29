import { Repeat } from "lucide-react";
import type { TaskStatus, TaskType } from "@/lib/generated/prisma/enums";
import type { StaffMessages } from "@/lib/i18n/staff";
import { fr } from "@/lib/i18n/staff/fr";

type TaskTexts = StaffMessages["tasks"];

const STATUS_STYLE: Record<TaskStatus, string> = {
  TODO: "border-line bg-white text-ink",
  IN_PROGRESS: "border-brand bg-brand-tint text-brand-deep",
  DONE: "border-success bg-[#e8f5e9] text-[#1b5e20]",
  CANCELLED: "border-line bg-surface-3 text-ink-muted line-through",
};

const pill = "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-caption font-medium";

/** Labels in the member's language (`t`, lib/i18n/staff), French by default. */
export function TaskTypeBadge({ type, t = fr.tasks }: { type: TaskType; t?: TaskTexts }) {
  return (
    <span className={`${pill} border-ink bg-white`} data-type={type}>
      {t.type[type]}
    </span>
  );
}

export function TaskStatusBadge({ status, t = fr.tasks }: { status: TaskStatus; t?: TaskTexts }) {
  return (
    <span className={`${pill} ${STATUS_STYLE[status]}`} data-testid="task-status" data-status={status}>
      {t.status[status]}
    </span>
  );
}

/** A cleaning between two stays the same day: the home must be ready by check-in time. */
export function TurnoverBadge({ t = fr.tasks }: { t?: TaskTexts }) {
  return (
    <span className={`${pill} border-error bg-[#fdecea] text-error`} data-testid="turnover">
      <Repeat className="size-3.5" aria-hidden="true" />
      {t.turnover}
    </span>
  );
}
