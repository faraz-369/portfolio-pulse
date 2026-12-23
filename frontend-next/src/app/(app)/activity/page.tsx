import { History, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  listAuditLogs,
  listProcessingLogs,
} from "@/lib/api/endpoints";
import type { AuditLogEntry, ProcessingLogEntry } from "@/lib/api/types";
import { requireToken, requireUser } from "@/lib/auth/session";
import { clampOffset, parseOffset } from "@/lib/pagination";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Activity" };

function humanise(value: string): string {
  return value.replace(/_/g, " ");
}

/** Name the outcome of a state change, so approvals and rejections stand out. */
function auditTitle(entry: AuditLogEntry): string {
  const details = entry.details_json;
  if (entry.action === "submission_state_changed" && details) {
    const { previous_state: from, new_state: to } = details;
    if (typeof to === "string") {
      // Recording a review keeps the submission in the same state.
      return from === to ? "submission reviewed" : `submission ${humanise(to)}`;
    }
  }
  return humanise(entry.action);
}

function AuditList({ entries }: { entries: AuditLogEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No audit entries yet.</p>;
  }

  return (
    <ol className="divide-y">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-foreground">
              {auditTitle(entry)}
            </p>
            <span className="text-xs text-muted-foreground">
              {formatDateTime(entry.created_at)}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {humanise(entry.entity_type)}
            {entry.entity_id ? (
              <>
                {" "}
                · <span className="num">{entry.entity_id.slice(0, 8)}</span>
              </>
            ) : null}
            {entry.actor_name ? (
              <>
                {" "}· {entry.actor_name}
              </>
            ) : null}
          </p>
          {entry.details_json && Object.keys(entry.details_json).length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs text-primary">
                Details
              </summary>
              <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 text-[11px] text-muted-foreground">
                {JSON.stringify(entry.details_json, null, 2)}
              </pre>
            </details>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function ProcessingList({ entries }: { entries: ProcessingLogEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No processing events yet.</p>;
  }

  return (
    <ol className="divide-y">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-foreground">
              {humanise(entry.event_type)}
              {entry.severity !== "info" ? (
                <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
                  {entry.severity}
                </span>
              ) : null}
            </p>
            <span className="text-xs text-muted-foreground">
              {formatDateTime(entry.created_at)}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{entry.message}</p>
          {entry.submission_id ? (
            <Link
              href={`/reports/${entry.submission_id}`}
              className="w-fit text-xs text-primary hover:underline"
            >
              Submission <span className="num">{entry.submission_id.slice(0, 8)}</span>
            </Link>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ processing_offset?: string; audit_offset?: string }>;
}) {
  const user = await requireUser(["admin", "analyst"]);
  const token = await requireToken();
  const params = await searchParams;
  const pageSize = 25;
  const requestedProcessingOffset = parseOffset(params.processing_offset);
  const requestedAuditOffset = parseOffset(params.audit_offset);

  const [processingFirst, auditFirst] = await Promise.all([
    listProcessingLogs(token, pageSize, requestedProcessingOffset),
    user.role === "admin"
      ? listAuditLogs(token, pageSize, requestedAuditOffset)
      : Promise.resolve(null),
  ]);
  const processingOffset = clampOffset(
    requestedProcessingOffset,
    processingFirst.total,
    pageSize,
  );
  const auditOffset =
    auditFirst === null
      ? 0
      : clampOffset(requestedAuditOffset, auditFirst.total, pageSize);
  const [processing, audit] = await Promise.all([
    processingOffset === requestedProcessingOffset
      ? Promise.resolve(processingFirst)
      : listProcessingLogs(token, pageSize, processingOffset),
    auditFirst === null
      ? Promise.resolve(null)
      : auditOffset === requestedAuditOffset
        ? Promise.resolve(auditFirst)
        : listAuditLogs(token, pageSize, auditOffset),
  ]);

  function activityHref(key: "processing_offset" | "audit_offset", offset: number) {
    const query = new URLSearchParams();
    const otherOffset =
      key === "processing_offset" ? auditOffset : processingOffset;
    const otherKey =
      key === "processing_offset" ? "audit_offset" : "processing_offset";
    if (offset > 0) query.set(key, String(offset));
    if (otherOffset > 0) query.set(otherKey, String(otherOffset));
    const encoded = query.toString();
    return encoded ? `/activity?${encoded}` : "/activity";
  }

  return (
    <>
      <PageHeader
        title="Activity"
        description="Two separate records: what people did, and what the pipeline did to each file. Neither is editable."
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <History aria-hidden="true" className="size-4 text-muted-foreground" />
            <CardTitle>Processing log</CardTitle>
          </CardHeader>
          <CardContent>
            <ProcessingList entries={processing.items} />
          </CardContent>
        </Card>
        {processing.total !== null ? (
          <Pagination
            noun="processing events"
            offset={processingOffset}
            limit={pageSize}
            total={processing.total}
            hrefForOffset={(nextOffset) =>
              activityHref("processing_offset", nextOffset)
            }
          />
        ) : null}

        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <ShieldCheck aria-hidden="true" className="size-4 text-muted-foreground" />
            <CardTitle>Audit log</CardTitle>
          </CardHeader>
          <CardContent>
            {audit === null ? (
              <EmptyState
                title="Administrators only"
                description="Your role can see processing events but not the audit trail. The API returns 403 for this endpoint, so the page does not even request it."
              />
            ) : (
              <AuditList entries={audit.items} />
            )}
          </CardContent>
        </Card>
        {audit && audit.total !== null ? (
          <Pagination
            noun="audit events"
            offset={auditOffset}
            limit={pageSize}
            total={audit.total}
            hrefForOffset={(nextOffset) =>
              activityHref("audit_offset", nextOffset)
            }
          />
        ) : null}
      </div>
    </>
  );
}
