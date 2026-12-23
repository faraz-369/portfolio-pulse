"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ApiError } from "@/lib/api/client";
import {
  addCompanySubmitter,
  deactivateCompany,
  updateCompany,
} from "@/lib/api/endpoints";
import { requireToken, requireUser } from "@/lib/auth/session";

const companySchema = z.object({
  identifier: z.string().trim().min(2).max(50),
  name: z.string().trim().min(2).max(160),
  industry: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000),
  website: z.string().trim().max(255),
});

const submitterSchema = z.object({
  full_name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(256),
});

export interface CompanyActionState {
  status?: "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
}

function firstFieldErrors(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function updateCompanyAction(
  companyId: string,
  _previous: CompanyActionState,
  formData: FormData,
): Promise<CompanyActionState> {
  await requireUser(["admin"]);
  const token = await requireToken();
  const parsed = companySchema.safeParse({
    identifier: String(formData.get("identifier") ?? ""),
    name: String(formData.get("name") ?? ""),
    industry: String(formData.get("industry") ?? ""),
    description: String(formData.get("description") ?? ""),
    website: String(formData.get("website") ?? ""),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error.issues) };
  }

  try {
    await updateCompany(token, companyId, {
      ...parsed.data,
      description: parsed.data.description || null,
      website: parsed.data.website || null,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        status: "error",
        message:
          error.status === 409
            ? "That identifier is already used in your organisation."
            : error.message,
      };
    }
    throw error;
  }

  revalidatePath(`/companies/${companyId}`);
  revalidatePath("/companies");
  return { status: "success", message: "Company details saved." };
}

export async function createSubmitterAction(
  companyId: string,
  _previous: CompanyActionState,
  formData: FormData,
): Promise<CompanyActionState> {
  await requireUser(["admin"]);
  const token = await requireToken();
  const parsed = submitterSchema.safeParse({
    full_name: String(formData.get("full_name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error.issues) };
  }

  try {
    await addCompanySubmitter(token, companyId, parsed.data);
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        status: "error",
        message:
          error.status === 409
            ? "An account with that email already exists."
            : error.message,
      };
    }
    throw error;
  }

  revalidatePath(`/companies/${companyId}`);
  return {
    status: "success",
    message:
      "Submitter account created. Share its temporary password through your approved secure channel.",
  };
}

export async function deactivateCompanyAction(
  companyId: string,
): Promise<CompanyActionState> {
  await requireUser(["admin"]);
  const token = await requireToken();

  try {
    await deactivateCompany(token, companyId);
  } catch (error) {
    if (error instanceof ApiError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }

  revalidatePath(`/companies/${companyId}`);
  revalidatePath("/companies");
  return { status: "success", message: "Company deactivated." };
}
