import { BarChart3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { CoverageBanner } from "@/components/shared/coverage-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { KpiCard } from "@/components/shared/kpi-card";
import { PageHeader } from "@/components/shared/page-header";
import { Count, Money } from "@/components/shared/value";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError } from "@/lib/api/client";
import {
  getCompany,
  getCompanyOverview,
  getCompanyTrends,
  getPortfolioOverview,
  getPortfolioTrends,
  listCompanies,
} from "@/lib/api/endpoints";
import type {
  CompanyOverview,
  CompanyTrendPoint,
  PortfolioTrendPoint,
} from "@/lib/api/types";
import { requireToken, requireUser } from "@/lib/auth/session";
import { formatCount, formatPercent, formatPeriod } from "@/lib/format";

export const metadata: Metadata = { title: "Analytics" };

const COMPARISON_LIMIT = 12;

type SearchParams = {
  company_id?: string;
  period?: string;
};

function periodKey(period: { year: number; month: number }): string {
  return `${period.year}-${String(period.month).padStart(2, "0")}`;
}

function selectedPoint<T extends { year: number; month: number }>(
  point: T,
  selectedPeriod: string,
): boolean {
  return (
    !selectedPeriod ||
    periodKey({ year: point.year, month: point.month }) === selectedPeriod
  );
}

function PortfolioTrends({
  points,
}: {
  points: PortfolioTrendPoint[];
}) {
  if (points.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No approved reports are available for this period.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Period</TableHead>
            <TableHead className="text-right">Companies</TableHead>
            <TableHead className="text-right">Revenue</TableHead>
            <TableHead className="text-right">Expenses</TableHead>
            <TableHead className="text-right">Profit</TableHead>
            <TableHead className="text-right">New customers</TableHead>
            <TableHead className="text-right">Customers</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {points.map((point) => (
            <TableRow key={periodKey(point)}>
              <TableCell className="font-medium text-foreground">
                {formatPeriod(point)}
              </TableCell>
              <TableCell className="num text-right">
                {formatCount(point.companies_reporting)}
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
                <Count value={point.new_customers} />
              </TableCell>
              <TableCell className="text-right">
                <Count value={point.customers} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function CompanyTrends({ points }: { points: CompanyTrendPoint[] }) {
  if (points.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No approved reports are available for this period.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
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
          {points.map((point) => (
            <TableRow key={point.period_id}>
              <TableCell className="font-medium text-foreground">
                {formatPeriod({ year: point.year, month: point.month })}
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
        </TableBody>
      </Table>
    </div>
  );
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireUser(["admin", "analyst", "viewer"]);
  const token = await requireToken();
  const params = await searchParams;
  const [overview, companyList, portfolioTrends] = await Promise.all([
    getPortfolioOverview(token),
    listCompanies(token, { status: "", limit: 200 }),
    getPortfolioTrends(token),
  ]);
  const companies = companyList.items;
  let selectedCompany = companies.find(
    (company) => company.id === params.company_id,
  );
  let companyUnavailable = false;
  if (params.company_id && !selectedCompany) {
    try {
      selectedCompany = await getCompany(token, params.company_id);
    } catch (error) {
      if (error instanceof ApiError && error.isNotFound) {
        companyUnavailable = true;
      } else {
        throw error;
      }
    }
  }

  let selectedOverview: CompanyOverview | null = null;
  let companyTrends: CompanyTrendPoint[] = [];
  if (selectedCompany) {
    [selectedOverview, companyTrends] = await Promise.all([
      getCompanyOverview(token, selectedCompany.id),
      getCompanyTrends(token, selectedCompany.id),
    ]);
  }

  const periodOptions = selectedCompany
    ? companyTrends.map((point) => ({
        key: periodKey({ year: point.year, month: point.month }),
        year: point.year,
        month: point.month,
      }))
    : portfolioTrends.map((point) => ({
        key: periodKey(point),
        year: point.year,
        month: point.month,
      }));
  const selectedPeriod = periodOptions.some(
    (period) => period.key === params.period,
  )
    ? params.period!
    : "";
  const visiblePortfolioTrends = portfolioTrends.filter((point) =>
    selectedPoint(point, selectedPeriod),
  );
  const visibleCompanyTrends = companyTrends.filter((point) =>
    selectedPoint(point, selectedPeriod),
  );
  const active = overview.active_companies;
  const approved = overview.submitted_reports;
  const comparisonCompanies = companies
    .filter((company) => company.status === "active")
    .slice(0, COMPARISON_LIMIT);
  const comparisonDetails = selectedCompany
    ? []
    : await Promise.all(
        comparisonCompanies.map(async (company) => ({
          company,
          overview: await getCompanyOverview(token, company.id),
        })),
      );
  const comparisonWithData = comparisonDetails.filter(
    (row) => row.overview.periods > 0,
  );

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Every figure comes from approved submissions. Use the filters to inspect one company or reporting period."
      />

      <Card className="mb-4">
        <form
          method="get"
          className="grid gap-3 p-4 sm:grid-cols-3"
          aria-label="Filter analytics"
        >
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>Company</span>
            <select
              name="company_id"
              defaultValue={selectedCompany?.id ?? ""}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
            >
              <option value="">Entire portfolio</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                  {company.status === "inactive" ? " (inactive)" : ""}
                </option>
              ))}
              {selectedCompany &&
              !companies.some((company) => company.id === selectedCompany?.id) ? (
                <option value={selectedCompany.id}>{selectedCompany.name}</option>
              ) : null}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span>Reporting period</span>
            <select
              name="period"
              defaultValue={selectedPeriod}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
            >
              <option value="">All periods</option>
              {periodOptions.map((period) => (
                <option key={period.key} value={period.key}>
                  {formatPeriod(period)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit" variant="outline">
              Apply filters
            </Button>
            {params.company_id || params.period ? (
              <Button variant="ghost" render={<Link href="/analytics" />}>
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {companyUnavailable ? (
        <p role="alert" className="mb-4 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">
          The selected company is not available in this organisation.
        </p>
      ) : null}

      {selectedCompany && selectedOverview ? (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">
            {selectedCompany.name}
          </h2>
          {selectedOverview.periods === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No approved data for this company"
              description="Company metrics appear after a submission is approved."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <KpiCard
                  label="Revenue"
                  value={<Money value={selectedOverview.revenue} />}
                  detail={`${selectedOverview.periods} approved periods`}
                />
                <KpiCard
                  label="Expenses"
                  value={<Money value={selectedOverview.expenses} />}
                  detail="Total across periods"
                />
                <KpiCard
                  label="Profit"
                  value={<Money value={selectedOverview.profit} />}
                  detail="Computed by the API"
                />
                <KpiCard
                  label="New customers"
                  value={<Count value={selectedOverview.new_customers} />}
                  detail="Total across periods"
                />
                <KpiCard
                  label="Customers"
                  value={<Count value={selectedOverview.latest_customers} />}
                  detail="Latest approved period"
                />
                <KpiCard
                  label="Cash balance"
                  value={<Money value={selectedOverview.latest_cash_balance} />}
                  detail="Latest approved period"
                />
              </div>
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>Company reporting history</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    The selected period filter applies to this table. Summary
                    totals above include all approved periods.
                  </p>
                </CardHeader>
                <CardContent>
                  <CompanyTrends points={visibleCompanyTrends} />
                </CardContent>
              </Card>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-4">
            <CoverageBanner periods={overview.latest_reporting_periods} />

            {active === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="No approved data yet"
                description="Analytics start once the first submission is approved."
                action={
                  <Button render={<Link href="/reports" />}>
                    View submissions
                  </Button>
                }
              />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  <KpiCard
                    label="Revenue"
                    value={<Money value={overview.total_revenue} />}
                    detail={`${formatCount(overview.metric_coverage.revenue ?? 0)} of ${active} companies`}
                  />
                  <KpiCard
                    label="Expenses"
                    value={<Money value={overview.total_expenses} />}
                    detail={`${formatCount(overview.metric_coverage.expenses ?? 0)} of ${active} companies`}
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
                    detail="Revenue minus expenses, computed by the API"
                  />
                  <KpiCard
                    label="Active companies"
                    value={<Count value={active} />}
                    detail={`${formatCount(approved)} submissions recorded`}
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

                <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
                  <Card className="overflow-hidden p-0">
                    <CardHeader className="px-4 pt-4">
                      <CardTitle>Company comparison</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Totals across approved periods. The first{" "}
                        {COMPARISON_LIMIT} active companies are shown.
                      </p>
                    </CardHeader>
                    <CardContent className="px-0 pb-0">
                      {comparisonWithData.length === 0 ? (
                        <p className="px-4 pb-4 text-sm text-muted-foreground">
                          No company has an approved report yet.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead className="text-right">Revenue</TableHead>
                                <TableHead className="text-right">Expenses</TableHead>
                                <TableHead className="text-right">Profit</TableHead>
                                <TableHead className="text-right">Latest</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {comparisonWithData.map(({ company, overview: detail }) => (
                                <TableRow key={company.id}>
                                  <TableCell className="max-w-48">
                                    <Link
                                      href={`/companies/${company.id}`}
                                      className="block truncate font-medium text-foreground hover:text-primary hover:underline"
                                    >
                                      {company.name}
                                    </Link>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Money value={detail.revenue} />
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Money value={detail.expenses} />
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Money value={detail.profit} />
                                  </TableCell>
                                  <TableCell className="num text-right whitespace-nowrap text-muted-foreground">
                                    {formatPeriod(detail.latest_reporting_period)}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Metric coverage</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {Object.entries({
                        revenue: "Revenue",
                        expenses: "Expenses",
                        customer_count: "Customers",
                        new_customers: "New customers",
                        employee_count: "Employees",
                        cash_balance: "Cash balance",
                      }).map(([key, label]) => {
                        const reported =
                          overview.metric_coverage[
                            key as keyof typeof overview.metric_coverage
                          ] ?? 0;
                        return (
                          <div key={key}>
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-muted-foreground">{label}</span>
                              <span className="num text-foreground">
                                {formatPercent(reported, active)}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{
                                  width: `${Math.min(100, (reported / active) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                      <p className="pt-2 text-xs text-muted-foreground">
                        A blank metric is “not reported”, never zero.
                      </p>
                    </CardContent>
                  </Card>
                </div>

                <Card className="overflow-hidden">
                  <CardHeader>
                    <CardTitle>Portfolio trends by reporting period</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Each row aggregates only submissions approved for that
                      exact period; missing values are not treated as zero.
                    </p>
                  </CardHeader>
                  <CardContent>
                    <PortfolioTrends points={visiblePortfolioTrends} />
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
