import { apiList, apiRequest } from "./client";
import type {
  AuditLogEntry,
  Company,
  CompanyInput,
  CompanyOverview,
  CompanyTrendPoint,
  LoginResponse,
  Organization,
  PortfolioOverview,
  PortfolioTrendPoint,
  ProcessingLogEntry,
  ReportingPeriod,
  ReportingTemplate,
  SubmissionDetail,
  SubmissionEvent,
  SubmissionListItem,
  SubmissionMetric,
  SubmissionStatus,
  TemplateMetric,
  User,
  ValidationError,
} from "./types";

type QueryValue = string | number | boolean | null | undefined;

function query(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    // An explicit empty string is meaningful for `status=` (include inactive
    // companies); only undefined/null mean "omit this parameter".
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

/* ------------------------------------------------------------------ auth */

export function login(email: string, password: string) {
  return apiRequest<LoginResponse>("/auth/login", {
    method: "POST",
    body: { email, password },
    token: null,
  });
}

export function demoLogin() {
  return apiRequest<LoginResponse>("/auth/demo", { method: "POST", token: null });
}

export function getDemoStatus() {
  return apiRequest<{ enabled: boolean }>("/auth/demo", { token: null });
}

export function getMe(token: string) {
  return apiRequest<User>("/auth/me", { token });
}

export function getOrganization(token: string) {
  return apiRequest<Organization>("/organizations/me", { token });
}

export function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
) {
  return apiRequest<{ status: string }>("/auth/change-password", {
    method: "POST",
    token,
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

/* ------------------------------------------------------------- companies */

export interface CompanyFilters {
  search?: string;
  industry?: string;
  status?: string | null;
  limit?: number;
  offset?: number;
}

export function listCompanies(token: string, filters: CompanyFilters = {}) {
  return apiList<Company>(`/companies${query({ ...filters })}`, { token });
}

export function getCompany(token: string, id: string) {
  return apiRequest<Company>(`/companies/${id}`, { token });
}

export function createCompany(token: string, input: CompanyInput) {
  return apiRequest<Company>("/companies", {
    method: "POST",
    token,
    body: input,
  });
}

export function updateCompany(token: string, id: string, input: CompanyInput) {
  return apiRequest<Company>(`/companies/${id}`, {
    method: "PATCH",
    token,
    body: input,
  });
}

export function deactivateCompany(token: string, id: string) {
  return apiRequest<{ status: string }>(`/companies/${id}`, {
    method: "DELETE",
    token,
  });
}

export function addCompanySubmitter(
  token: string,
  companyId: string,
  input: { full_name: string; email: string; password: string },
) {
  return apiRequest<{
    id: string;
    email: string;
    role: string;
    company_id: string;
  }>(`/companies/${companyId}/submitters`, {
    method: "POST",
    token,
    body: input,
  });
}

/* --------------------------------------------------- reporting settings */

export function listTemplates(token: string) {
  return apiRequest<ReportingTemplate[]>("/reporting-templates", { token });
}

export function createTemplate(
  token: string,
  input: { name: string; description?: string | null; metrics: TemplateMetric[] },
) {
  return apiRequest<ReportingTemplate>("/reporting-templates", {
    method: "POST",
    token,
    body: input,
  });
}

export function createTemplateVersion(
  token: string,
  templateId: string,
  input: { description?: string | null; metrics: TemplateMetric[] },
) {
  return apiRequest<ReportingTemplate>(
    `/reporting-templates/${templateId}/versions`,
    { method: "POST", token, body: input },
  );
}

export function listPeriods(token: string) {
  return apiRequest<ReportingPeriod[]>("/reporting-periods", { token });
}

export function createPeriod(
  token: string,
  input: { year: number; month: number; template_id?: string | null },
) {
  return apiRequest<ReportingPeriod>("/reporting-periods", {
    method: "POST",
    token,
    body: input,
  });
}

/* ----------------------------------------------------------- submissions */

export interface ReportFilters {
  status?: SubmissionStatus | "";
  company_id?: string;
  reporting_period_id?: string;
  limit?: number;
  offset?: number;
}

export function listReports(token: string, filters: ReportFilters = {}) {
  return apiList<SubmissionListItem>(`/reports${query({ ...filters })}`, {
    token,
  });
}

export function getReport(token: string, id: string) {
  return apiRequest<SubmissionDetail>(`/reports/${id}`, { token });
}

export function getReportErrors(
  token: string,
  id: string,
  limit = 50,
  offset = 0,
) {
  return apiList<ValidationError>(
    `/reports/${id}/errors${query({ limit, offset })}`,
    { token },
  );
}

export function getReportEvents(token: string, id: string) {
  return apiRequest<SubmissionEvent[]>(`/reports/${id}/events`, { token });
}

export function getReportMetrics(token: string, id: string) {
  return apiRequest<SubmissionMetric[]>(`/reports/${id}/metrics`, { token });
}

export function getReportLogs(token: string, id: string) {
  return apiRequest<ProcessingLogEntry[]>(`/reports/${id}/logs`, { token });
}

export function reviewReport(
  token: string,
  id: string,
  comment: string | null,
) {
  return apiRequest<{ id: string; status: string; reviewed: boolean }>(
    `/reports/${id}/review`,
    { method: "POST", token, body: { comment } },
  );
}

export function decideReport(
  token: string,
  id: string,
  decision: "approved" | "rejected",
  reason: string | null,
) {
  return apiRequest<{ id: string; status: string }>(
    `/reports/${id}/decision`,
    { method: "POST", token, body: { decision, reason } },
  );
}

/* ------------------------------------------------------------- analytics */

export function getPortfolioOverview(token: string) {
  return apiRequest<PortfolioOverview>("/analytics/portfolio/overview", {
    token,
  });
}

export function getPortfolioTrends(token: string) {
  return apiRequest<PortfolioTrendPoint[]>("/analytics/portfolio/trends", {
    token,
  });
}

export function getCompanyOverview(token: string, companyId: string) {
  return apiRequest<CompanyOverview>(
    `/analytics/companies/${companyId}/overview`,
    { token },
  );
}

export function getCompanyTrends(token: string, companyId: string) {
  return apiRequest<CompanyTrendPoint[]>(
    `/analytics/companies/${companyId}/trends`,
    { token },
  );
}

/* -------------------------------------------------------------- history */

export function listAuditLogs(token: string, limit = 100, offset = 0) {
  return apiList<AuditLogEntry>(`/audit-logs${query({ limit, offset })}`, {
    token,
  });
}

export function listProcessingLogs(token: string, limit = 100, offset = 0) {
  return apiList<ProcessingLogEntry>(
    `/processing-logs${query({ limit, offset })}`,
    { token },
  );
}
