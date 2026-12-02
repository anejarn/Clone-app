"use client";

import { useActionState } from "react";
import { claimTaskAction } from "@/app/admin/taches-libres/actions";
import { Button } from "@/components/ui/Button";

/** « Prendre cette tâche »: the signed-in member takes a free task (first come, first served). */
export function ClaimButton({ taskId, t }: { taskId: string; t: { take: string; taking: string } }) {
  const [state, action, pending] = useActionState(claimTaskAction.bind(null, taskId), {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 md:justify-end">
      <Button type="submit" variant="dark" size="sm" disabled={pending} data-testid="claim-task">
        {pending ? t.taking : t.take}
      </Button>
      {state.error && (
        <span role="alert" className="w-full text-caption text-error">
          {state.error}
        </span>
      )}
    </form>
  );
}
