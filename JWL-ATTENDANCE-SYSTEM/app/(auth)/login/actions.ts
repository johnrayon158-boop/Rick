"use server";

import { redirect } from "next/navigation";
import { getSafeRedirectPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";
import { recordAuditEvent } from "@/services/audit-logging";
import { loginSchema } from "@/validators/auth";

function getSignInErrorCode(error: { code?: string; status?: number }) {
  if (error.code === "email_not_confirmed") {
    return "email_not_confirmed";
  }

  if (error.code === "user_banned") {
    return "user_banned";
  }

  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return "rate_limited";
  }

  if (
    error.code === "invalid_credentials" ||
    error.status === 400 ||
    error.status === 401
  ) {
    return "invalid_credentials";
  }

  return "auth_failed";
}

function redirectToLogin(
  errorCode: string,
  nextPath: string,
  diagnostic?: { status?: number; code: string },
): never {
  const query = new URLSearchParams({
    error: errorCode,
    next: nextPath,
  });

  if (diagnostic) {
    if (typeof diagnostic.status === "number") {
      query.set("auth_status", String(diagnostic.status));
    }
    query.set("auth_code", diagnostic.code);
  }

  redirect(`/login?${query.toString()}`);
}

export async function loginAction(formData: FormData): Promise<void> {
  const next = formData.get("next");
  const redirectPath = getSafeRedirectPath(
    typeof next === "string" ? next : null,
  );
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const input = loginSchema.safeParse({
    email: typeof rawEmail === "string" ? rawEmail.trim() : "",
    password: typeof rawPassword === "string" ? rawPassword : "",
  });

  if (!input.success) {
    redirectToLogin("invalid_input", redirectPath);
  }

  let signInError: { code?: string; status?: number } | null = null;
  let signedInProfileId: string | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword(input.data);
    signInError = error;
    signedInProfileId = data.user?.id ?? null;
  } catch {
    await recordAuditEvent({
      action: "auth_login_failed",
      entityTable: "auth",
      metadata: {
        attemptedEmail: input.data.email.trim().toLowerCase(),
        reason: "auth_unavailable",
      },
    });
    redirectToLogin("auth_unavailable", redirectPath);
  }

  if (signInError) {
    await recordAuditEvent({
      action: "auth_login_failed",
      entityTable: "auth",
      metadata: {
        attemptedEmail: input.data.email.trim().toLowerCase(),
        status: signInError.status ?? null,
        code:
          typeof signInError.code === "string" &&
          /^[a-z0-9_]{1,60}$/i.test(signInError.code)
            ? signInError.code
            : "unknown",
      },
    });
    const errorCode = getSignInErrorCode(signInError);

    if (errorCode === "auth_failed") {
      const diagnosticCode =
        typeof signInError.code === "string" &&
        /^[a-z0-9_]{1,60}$/i.test(signInError.code)
          ? signInError.code
          : "unknown";

      console.error("Supabase Auth sign-in returned an unrecognized error.", {
        status: signInError.status,
        code: diagnosticCode,
      });
      redirectToLogin(errorCode, redirectPath, {
        status: signInError.status,
        code: diagnosticCode,
      });
    }

    redirectToLogin(errorCode, redirectPath);
  }

  await recordAuditEvent({
    action: "auth_login",
    actorProfileId: signedInProfileId,
    entityTable: "auth",
    entityId: signedInProfileId ?? undefined,
    metadata: {
      method: "password",
      email: input.data.email.trim().toLowerCase(),
    },
  });

  redirect(redirectPath);
}
