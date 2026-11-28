import { Suspense, use } from "react";
import { Alert } from "@/components/ui/alert";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";

function AccountSetupNotice({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { error } = use(searchParams);
  const showProfileSetupError =
    (Array.isArray(error) ? error[0] : error) === "profile_missing";

  if (!showProfileSetupError) {
    return null;
  }

  return (
    <Alert className="mb-5" title="Account setup is incomplete" tone="error">
      Supabase accepted your sign-in, but this account has no JWL profile and
      role yet. Apply the database migrations and run the profile setup SQL in
      the README, then sign in again.
    </Alert>
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseHostname =
    supabaseUrl && URL.canParse(supabaseUrl)
      ? new URL(supabaseUrl).hostname
      : null;
  const isLocalSupabase = ["localhost", "127.0.0.1"].includes(
    supabaseHostname ?? "",
  );
  const isHostedDevelopment =
    process.env.NODE_ENV === "development" &&
    Boolean(supabaseUrl) &&
    !isLocalSupabase;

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
      {isHostedDevelopment && (
        <Alert className="mb-5" title="Connected to hosted Supabase" tone="info">
          Only accounts created in this Supabase project can sign in here. The
          local demo account is not created in hosted projects.
        </Alert>
      )}
      <Suspense fallback={null}>
        <AccountSetupNotice searchParams={searchParams} />
      </Suspense>
      <LoginForm />
    </AuthCard>
  );
}
