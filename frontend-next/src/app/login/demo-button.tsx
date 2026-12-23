"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { demoLoginAction, type LoginState } from "@/lib/auth/actions";

const INITIAL: LoginState = {};

export function DemoButton() {
  const [state, formAction, pending] = useActionState(demoLoginAction, INITIAL);

  return (
    <form action={formAction} className="mt-6 border-t border-border pt-6">
      <Button
        type="submit"
        variant="outline"
        className="w-full"
        disabled={pending}
      >
        {pending ? "Opening demo…" : "Try the demo"}
      </Button>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        No account needed. View-only, with made-up companies and figures.
      </p>
      {state.error ? (
        <p role="alert" className="mt-2 text-center text-xs text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
