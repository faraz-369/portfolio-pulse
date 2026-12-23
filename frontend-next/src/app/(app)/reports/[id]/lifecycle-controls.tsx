"use client";

import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useActionState, useMemo } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Role } from "@/lib/api/types";

import {
  decideSubmissionAction,
  reviewSubmissionAction,
  type LifecycleActionState,
} from "./actions";

const INITIAL: LifecycleActionState = {};

type LifecycleAction = (
  previous: LifecycleActionState,
  formData: FormData,
) => Promise<LifecycleActionState>;

/**
 * A successful review or decision removes its own form from the page, taking
 * any inline message with it. The toast lives in the root layout, so the
 * confirmation is still visible afterwards.
 */
function withSuccessToast(action: LifecycleAction): LifecycleAction {
  return async (previous, formData) => {
    const result = await action(previous, formData);
    if (result.status === "success" && result.message) {
      toast.success(result.message);
    }
    return result;
  };
}

function ActionMessage({ state }: { state: LifecycleActionState }) {
  if (!state.message) return null;
  const success = state.status === "success";
  return (
    <p
      role={success ? "status" : "alert"}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
        success
          ? "border-success/20 bg-success-soft text-success"
          : "border-danger/20 bg-danger-soft text-danger"
      }`}
    >
      {success ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      ) : (
        <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      )}
      {state.message}
    </p>
  );
}

export function ReviewControl({
  submissionId,
}: {
  submissionId: string;
}) {
  const action = useMemo(
    () => withSuccessToast(reviewSubmissionAction.bind(null, submissionId)),
    [submissionId],
  );
  const [state, formAction, pending] = useActionState(action, INITIAL);

  return (
    <form action={formAction} className="space-y-3" noValidate>
      <ActionMessage state={state} />
      <label htmlFor="review-comment" className="text-sm font-medium">
        Review note <span className="text-muted-foreground">(optional)</span>
      </label>
      <Textarea
        id="review-comment"
        name="comment"
        rows={3}
        maxLength={2000}
        aria-invalid={state.fieldErrors?.comment ? true : undefined}
      />
      {state.fieldErrors?.comment ? (
        <p role="alert" className="text-xs text-danger">
          {state.fieldErrors.comment}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Recording review…" : "Record review"}
      </Button>
    </form>
  );
}

function DecisionForm({
  submissionId,
  decision,
}: {
  submissionId: string;
  decision: "approved" | "rejected";
}) {
  const action = useMemo(
    () =>
      withSuccessToast(
        decideSubmissionAction.bind(null, submissionId, decision),
      ),
    [submissionId, decision],
  );
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const rejecting = decision === "rejected";

  return (
    <form action={formAction} className="space-y-3" noValidate>
      <ActionMessage state={state} />
      {rejecting ? (
        <>
          <label htmlFor="decision-reason" className="text-sm font-medium">
            Rejection reason
          </label>
          <Textarea
            id="decision-reason"
            name="reason"
            rows={3}
            maxLength={2000}
            required
            aria-invalid={state.fieldErrors?.reason ? true : undefined}
          />
          {state.fieldErrors?.reason ? (
            <p role="alert" className="text-xs text-danger">
              {state.fieldErrors.reason}
            </p>
          ) : null}
        </>
      ) : null}
      <Button
        type="submit"
        variant={rejecting ? "destructive" : "default"}
        disabled={pending}
      >
        {pending
          ? rejecting
            ? "Rejecting…"
            : "Approving…"
          : rejecting
            ? "Reject submission"
            : "Approve submission"}
      </Button>
    </form>
  );
}

export function DecisionControls({
  submissionId,
  role,
}: {
  submissionId: string;
  role: Role;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {role === "admin" ? (
        <DecisionForm submissionId={submissionId} decision="approved" />
      ) : null}
      {role === "admin" ? (
        <DecisionForm submissionId={submissionId} decision="rejected" />
      ) : null}
    </div>
  );
}
