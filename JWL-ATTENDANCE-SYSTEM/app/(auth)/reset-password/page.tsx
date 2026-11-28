import { AuthCard } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export default function ResetPasswordPage() {
  return (
    <AuthCard
      title="Choose a new password"
      description="Use at least eight characters for your new password."
    >
      <ResetPasswordForm />
    </AuthCard>
  );
}
