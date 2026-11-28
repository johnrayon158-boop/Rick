"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  logoutAction,
  type LogoutActionState,
} from "@/app/logout/actions";

export function LogoutButton() {
  const [state, formAction, isPending] = useActionState(
    logoutAction,
    {} satisfies LogoutActionState,
  );

  return (
    <div className="flex flex-col items-end gap-2">
      <form action={formAction}>
        <Button size="sm" variant="outline" disabled={isPending} type="submit">
          {isPending ? "Signing out..." : "Sign out"}
        </Button>
      </form>
      {state.error && (
        <Alert className="max-w-64" tone="error">
          {state.error}
        </Alert>
      )}
    </div>
  );
}
