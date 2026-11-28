import { Suspense, use } from "react";
import { Alert } from "@/components/ui/alert";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";

type LoginSearchParams = Promise<{
  auth_code?: string | string[];
  auth_status?: string | string[];
  error?: string | string[];
  next?: string | string[];
}>;

function getLoginErrorMessage(error: string | undefined) {
  switch (error) {
    case "profile_missing":
      return "Supabase accepted your sign-in, but this account has no JWL profile and role yet. Apply the database migrations and run the profile setup SQL in the README, then sign in again.";
    case "email_not_confirmed":
      return "Confirm your work email using the Supabase Auth email, then sign in again.";
    case "user_banned":
      return "This account is inactive. Contact your JWL administrator.";
    case "rate_limited":
      return "Too many sign-in attempts. Wait a few minutes and try again.";
    case "invalid_credentials":
      return "Email or password is incorrect. Confirm this account exists in the hosted Supabase project shown above, then set a new password in Supabase Auth if needed.";
    case "invalid_input":
      return "Enter a valid work email and password.";
    case "auth_unavailable":
      return "Unable to reach Supabase Auth. Check the connection and Supabase URL, then try again.";
    case "auth_failed":
      return "Supabase returned an unexpected sign-in error. Share the diagnostic code with your administrator, but never share your password.";
    default:
      return null;
  }
}

function LoginFormContent({
  searchParams,
}: {
  searchParams: LoginSearchParams;
}) {
  const { auth_code, auth_status, error, next } = use(searchParams);
  const errorCode = Array.isArray(error) ? error[0] : error;
  const diagnosticCode = Array.isArray(auth_code) ? auth_code[0] : auth_code;
  const diagnosticStatus = Array.isArray(auth_status)
    ? auth_status[0]
    : auth_status;
  const errorMessage = getLoginErrorMessage(errorCode);
  const nextPath = Array.isArray(next) ? (next[0] ?? null) : (next ?? null);

  return (
    <>
      {errorMessage && (
        <Alert
          className="mb-5"
          title={errorCode === "profile_missing" ? "Account setup is incomplete" : undefined}
          tone="error"
        >
          {errorMessage}
          {errorCode === "auth_failed" && diagnosticCode && (
            <p className="mt-1 text-xs">
              Diagnostic:{" "}
              {diagnosticStatus && /^\d{3}$/.test(diagnosticStatus)
                ? `HTTP ${diagnosticStatus}, `
                : ""}
              {diagnosticCode}
            </p>
          )}
        </Alert>
      )}
      <LoginForm nextPath={nextPath} />
    </>
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: LoginSearchParams;
}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseHostname =
    supabaseUrl && URL.canParse(supabaseUrl)
      ? new URL(supabaseUrl).hostname
      : null;
  const isLocalSupabase = ["localhost", "127.0.0.1"].includes(
    supabaseHostname ?? "",
  );

  return (
    <AuthCard
      title="Sign in to your account"
      description="Use your JWL work email and password to continue."
    >
      {process.env.NODE_ENV === "development" && isLocalSupabase && (
        <Alert className="mb-5" title="Local demo account" tone="info">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt>Email</dt>
            <dd className="font-mono">demo@jwl.test</dd>
            <dt>Password</dt>
            <dd className="font-mono">JWL-Demo-2026!</dd>
          </dl>
        </Alert>
      )}
      <Suspense fallback={null}>
        <LoginFormContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}
