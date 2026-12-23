import { ArrowLeft, Building2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CompanyManagement } from "./company-management";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { KpiCard } from "@/components/shared/kpi-card";
import { PageHeader } from "@/components/shared/page-header";
import { Count, Money } from "@/components/shared/value";
import { ApiError } from "@/lib/api/client";
import {
  getCompany,
  getCompanyOverview,
  getCompanyTrends,
  listPeriods,
} from "@/lib/api/endpoints";
import { requireToken, requireUser } from "@/lib/auth/session";
import { formatPeriod } from "@/lib/format";

export const metadata: Metadata = { title: "Company" };

type CompanySearchParams = { period?: string };

function safeWebsite(value: string | null): string | null {
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : null;
}

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<CompanySearchParams>;
}) {
  const user = await requireUser();
  const token = await requireToken();
  const [{ id }, query] = await Promise.all([params, searchParams]);

  let company;
  try {
    company = await getCompany(token, id);
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) notFound();
    throw error;
  }

  const [overview, trends, periods] = await Promise.all([
    getCompanyOverview(token, id),
    getCompanyTrends(token, id),
    listPeriods(token),
  ]);

  const periodById = new Map(
    periods.map((period) => [
      period.id,
      { year: period.year, month: period.month },
    ]),
  );
  const selectedPeriod =
    query.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.period)
      ? query.period
      : "";
  const visibleTrends = selectedPeriod
    ? trends.filter(
        (point) =>
          point.year !== undefined &&
          point.month !== undefined &&
          `${point.year}-${String(point.month).padStart(2, "0")}` ===
            selectedPeriod,
      )
    : trends;

  const website = safeWebsite(company.website);

  return (
    <>
      <div className="mb-3">
        <Button variant="ghost" size="sm" render={<Link href="/companies" />}>
          <ArrowLeft aria-hidden="true" />
          Companies
        </Button>
      </div>

      <PageHeader
        title={company.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="num font-medium text-foreground">
              {company.identifier}
            </span>
            <span aria-hidden="true">·</span>
            <span>{company.industry}</span>
            {website ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  Website
                </a>
              </>
            ) : null}
          </span>
        }
        actions={
          <span
            className={
              company.status === "active"
                ? "inline-flex items-center rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success"
                : "inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
            }
          >
            {company.status === "active" ? "Active" : "Inactive"}
          </span>
        }
      />

      {company.description ? (
        <p className="mb-6 max-w-3xl text-sm text-muted-foreground">
          {company.description}
        </p>
      ) : null}

      {user.role === "admin" ? (
        <CompanyManagement company={company} />
      ) : null}

      {overview.periods === 0 ? (
        <EmptyState
          icon={Building2}
          title="No approved reports for this company"
          description="Figures appear here after a submission for this company is approved."
        />
      ) : (
        <>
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
              detail="Computed by the API"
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

          <Card className="mt-6 overflow-hidden">
            <CardHeader>
              <CardTitle>Approved periods</CardTitle>
              <p className="text-xs text-muted-foreground">
                Revenue, expenses and profit are totals for each period.
                Customers are a point-in-time figure. Summary KPIs above cover
                all approved periods.
              </p>
            </CardHeader>
            <CardContent className="space-y-3 px-0">
              <form method="get" className="px-4">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Reporting period</span>
                  <select
                    name="period"
                    defaultValue={selectedPeriod}
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  >
                    <option value="">All approved periods</option>
                    {trends.map((point) => (
                      <option
                        key={point.period_id}
                        value={`${point.year}-${String(point.month).padStart(2, "0")}`}
                      >
                        {formatPeriod({ year: point.year, month: point.month })}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" variant="outline" size="sm">
                    Filter
                  </Button>
                </label>
              </form>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                    <TableHead className="text-right">Expenses</TableHead>
                    <TableHead className="text-right">Profit</TableHead>
                    <TableHead className="text-right">Customers</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleTrends
                    .slice()
                    .reverse()
                    .map((point) => (
                      <TableRow key={point.period_id}>
                        <TableCell className="font-medium text-foreground">
                          {formatPeriod(
                            point.year !== undefined && point.month !== undefined
                              ? { year: point.year, month: point.month }
                              : periodById.get(point.period_id) ?? null,
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Money value={point.revenue} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Money value={point.expenses} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Money value={point.profit} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Count value={point.customers} />
                        </TableCell>
                      </TableRow>
                    ))}
                    {visibleTrends.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="py-6 text-center text-muted-foreground"
                        >
                          No approved data for this period.
                        </TableCell>
                      </TableRow>
                    ) : null}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
