import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Brand } from "@/components/layout/brand";
import { getDemoStatus } from "@/lib/api/endpoints";
import { getSessionUser } from "@/lib/auth/session";

import { DemoButton } from "./demo-button";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  const { next } = await searchParams;
  // The sign-in form must still render when the API is unreachable.
  const demoEnabled = await getDemoStatus().then(
    (status) => status.enabled,
    () => false,
  );
  const showDemoHint = process.env.NODE_ENV !== "production";

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden flex-col justify-between border-r border-border bg-sidebar p-10 lg:flex">
        <Brand href="/login" />

        <div className="max-w-md">
          <h2 className="text-2xl leading-9 font-semibold tracking-tight text-foreground">
            Monthly reporting that survives scrutiny.
          </h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Companies submit CSV files. Every row is validated deterministically,
            reviewed by a second person, and only approved figures reach the
            portfolio totals.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-muted-foreground">
            <li>Row-level validation with stable error codes</li>
            <li>Separation of duties between upload and review</li>
            <li>Approved-only analytics, with period differences disclosed</li>
          </ul>
        </div>

        {showDemoHint ? (
          <p className="max-w-md rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
            Development build. Demo accounts exist only after running the seed
            script; the password is set by <code>DEMO_PASSWORD</code>.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Authorised users only. All activity is logged.
          </p>
        )}
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Brand href="/login" />
          </div>

          <h1 className="text-2xl leading-9 font-semibold tracking-tight text-foreground">
            Sign in
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in to your PortfolioPulse account.
          </p>

          <div className="mt-6">
            <LoginForm next={next ?? "/dashboard"} />
          </div>
          {demoEnabled ? <DemoButton /> : null}
        </div>
      </main>
    </div>
  );
}
