import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <AuthCard
      title="Sign in to your account"
      description="Use your JWL work email and password to continue."
    >
      <LoginForm />
    </AuthCard>
  );
}
