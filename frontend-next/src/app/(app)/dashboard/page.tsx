import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CoverageBanner } from "@/components/shared/coverage-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { KpiCard } from "@/components/shared/kpi-card";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Count, Money } from "@/components/shared/value";
import {
  getCompanyOverview,
  getPortfolioOverview,
  listReports,
} from "@/lib/api/endpoints";
import type { MetricKey, PortfolioOverview } from "@/lib/api/types";
import { requireToken, requireUser } from "@/lib/auth/session";
import {
  formatCount,
  formatDate,
  formatPercent,
  formatPeriod,
  formatRelative,
} from "@/lib/format";

export const metadata: Metadata = { title: "Dashboard" };

const METRIC_LABELS: Record<MetricKey, string> = {
  revenue: "Revenue",
  expenses: "Expenses",
  customer_count: "Customers",
  new_customers: "New customers",
  employee_count: "Employees",
  cash_balance: "Cash balance",
};

function latestPeriod(overview: PortfolioOverview) {
  const periods = overview.latest_reporting_periods;
  if (periods.length === 0) return null;
  return periods.reduce((latest, period) =>
    period.year > latest.year ||
    (period.year === latest.year && period.month > latest.month)
      ? period
      : latest,
  );
}

export default async function DashboardPage() {
  const user = await requireUser();
  const token = await requireToken();
  const reports = await listReports(token, { limit: 8 });

  if (user.role === "company_submitter") {
    if (!user.company_id) {
      return (
        <>
          <PageHeader title="Dashboard" />
          <EmptyState
            title="No company is linked to this account"
            description="Ask an administrator to link your account to a company before uploading reports."
          />
        </>
      );
    }
    const overview = await getCompanyOverview(token, user.company_id);

    return (
      <>
        <PageHeader
          title="Dashboard"
          description={
            overview.latest_reporting_period
              ? `Approved data through ${formatPeriod(overview.latest_reporting_period)}.`
              : "No approved reports yet."
          }
          actions={
            <Button render={<Link href="/upload" />}>Upload report</Button>
          }
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <KpiCard
            label="Revenue"
            value={<Money value={overview.revenue} />}
            detail={`Total across ${overview.periods} approved ${overview.periods === 1 ? "period" : "periods"}`}
          />
          <KpiCard
            label="Expenses"
            value={<Money value={overview.expenses} />}
            detail="Total across approved periods"
          />
          <KpiCard
            label="Profit"
            value={<Money value={overview.profit} />}
            tone={
              overview.profit === null
                ? "default"
                : overview.profit.startsWith("-")
                  ? "negative"
                  : "positive"
            }
            detail="Revenue minus expenses, computed by the API"
          />
          <KpiCard
            label="Customers"
            value={<Count value={overview.latest_customers} />}
            detail="Latest approved period"
          />
          <KpiCard
            label="Employees"
            value={<Count value={overview.latest_employees} />}
            detail="Latest approved period"
          />
          <KpiCard
            label="Cash balance"
            value={<Money value={overview.latest_cash_balance} />}
            detail="Latest approved period"
          />
        </div>

        <div className="mt-6">
          <RecentSubmissions reports={reports.items} canUpload />
        </div>
      </>
    );
  }

  const overview = await getPortfolioOverview(token);
  const latest = latestPeriod(overview);
  const active = overview.active_companies;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={
          latest
            ? `Approved figures through ${formatPeriod(latest)}. Totals use each company's latest approved report.`
            : "No approved reports yet — totals appear after the first approval."
        }
        actions={
          user.role === "admin" || user.role === "analyst" ? (
            <Button render={<Link href="/upload" />}>Upload report</Button>
          ) : undefined
        }
      />

      <div className="space-y-4">
        <CoverageBanner periods={overview.latest_reporting_periods} />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <KpiCard
            label="Revenue"
            value={<Money value={overview.total_revenue} />}
            detail={`${formatCount(overview.metric_coverage.revenue ?? 0)} of ${active} companies reported`}
          />
          <KpiCard
            label="Expenses"
            value={<Money value={overview.total_expenses} />}
            detail={`${formatCount(overview.metric_coverage.expenses ?? 0)} of ${active} companies reported`}
          />
          <KpiCard
            label="Profit"
            value={<Money value={overview.total_profit} />}
            tone={
              overview.total_profit === null
                ? "default"
                : overview.total_profit.startsWith("-")
                  ? "negative"
                  : "positive"
            }
            detail="Computed by the API from approved reports"
          />
          <KpiCard
            label="Active companies"
            value={<Count value={active} />}
            detail={`${formatCount(overview.submitted_reports)} submissions recorded`}
          />
          <KpiCard
            label="Customers"
            value={<Count value={overview.total_customers} />}
            detail="Latest report per company"
          />
          <KpiCard
            label="Cash balance"
            value={<Money value={overview.total_cash_balance} />}
            detail="Latest report per company"
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <RecentSubmissions reports={reports.items} />

          <Card>
            <CardHeader>
              <CardTitle>Reporting coverage</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Latest approved periods
                </p>
                {overview.latest_reporting_periods.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No approved reports yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {overview.latest_reporting_periods
                      .slice()
                      .sort((a, b) => b.year - a.year || b.month - a.month)
                      .slice(0, 4)
                      .map((period) => (
                        <li
                          key={`${period.year}-${period.month}`}
                          className="flex items-center justify-between text-sm"
                        >
                          <span className="text-muted-foreground">
                            {formatPeriod(period)}
                          </span>
                          <span className="num text-foreground">
                            {period.company_count}{" "}
                            <span className="text-muted-foreground">
                              {period.company_count === 1 ? "company" : "companies"}
                            </span>
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Metric coverage
                </p>
                <ul className="space-y-1.5">
                  {(Object.keys(METRIC_LABELS) as MetricKey[]).map((key) => {
                    const reported = overview.metric_coverage[key] ?? 0;
                    return (
                      <li
                        key={key}
                        className="flex items-center justify-between text-sm"
                      >
                        <span className="text-muted-foreground">
                          {METRIC_LABELS[key]}
                        </span>
                        <span className="num text-foreground">
                          {formatPercent(reported, active)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function RecentSubmissions({
  reports,
  canUpload = false,
}: {
  reports: Awaited<ReturnType<typeof listReports>>["items"];
  canUpload?: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Recent submissions</CardTitle>
        <Link
          href="/reports"
          className="rounded-sm text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          View all
        </Link>
      </CardHeader>
      <CardContent className="px-0">
        {reports.length === 0 ? (
          <div className="px-4 pb-2">
            <EmptyState
              title="No submissions yet"
              description="Upload a CSV to create the first submission."
              action={
                canUpload ? (
                  <Button size="sm" render={<Link href="/upload" />}>
                    Upload report
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.map((report) => (
                <TableRow key={report.id}>
                  <TableCell className="max-w-64">
                    <Link
                      href={`/reports/${report.id}`}
                      className="block truncate font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {report.filename}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={report.status} />
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {report.valid_rows}
                    {report.invalid_rows > 0 ? (
                      <span className="text-danger"> +{report.invalid_rows}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    <span title={formatDate(report.submitted_at)}>
                      {formatRelative(report.submitted_at)}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
