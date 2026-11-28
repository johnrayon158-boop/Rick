import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      title="Reset your password"
      description="Enter your work email and we will send a reset link if an account exists."
    >
      <ForgotPasswordForm />
    </AuthCard>
  );
}
