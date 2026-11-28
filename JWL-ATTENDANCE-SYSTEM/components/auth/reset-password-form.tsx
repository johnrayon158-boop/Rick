"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError, TextInput } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from "@/validators/auth";

type RecoveryStatus = "checking" | "ready" | "unavailable";

export function ResetPasswordForm() {
  const router = useRouter();
  const [recoveryStatus, setRecoveryStatus] =
    useState<RecoveryStatus>("checking");
  const [formError, setFormError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
  });

  useEffect(() => {
    let active = true;

    void createClient()
      .auth.getUser()
      .then(({ data, error }) => {
        if (active) {
          setRecoveryStatus(!error && data.user ? "ready" : "unavailable");
        }
      })
      .catch(() => {
        if (active) {
          setRecoveryStatus("unavailable");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setFormError(null);

    try {
      const { error } = await createClient().auth.updateUser({
        password: values.password,
      });

      if (error) {
        setFormError("The reset session expired. Request a new password link.");
        return;
      }

      setUpdated(true);
      router.refresh();
    } catch {
      setFormError("Unable to update your password right now. Try again later.");
    }
  };

  if (recoveryStatus === "checking") {
    return <p className="text-sm text-muted" role="status">Verifying reset link...</p>;
  }

  if (recoveryStatus === "unavailable") {
    return (
      <div className="space-y-4">
        <Alert tone="warning">
          This password reset link is invalid, expired, or already used.
        </Alert>
        <Link
          className="inline-flex text-sm font-semibold text-jwl-green hover:text-jwl-dark-green"
          href="/forgot-password"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  if (updated) {
    return (
      <div className="space-y-4">
        <Alert tone="success">
          Your password has been updated.
        </Alert>
        <Link
          className="inline-flex text-sm font-semibold text-jwl-green hover:text-jwl-dark-green"
          href="/dashboard"
        >
          Continue to attendance
        </Link>
      </div>
    );
  }

  return (
    <form
      className="space-y-5"
      method="post"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
    >
      <div>
        <label className="text-sm font-semibold text-jwl-dark-green" htmlFor="password">
          New password
        </label>
        <TextInput
          autoComplete="new-password"
          id="password"
          type="password"
          {...register("password")}
          aria-invalid={Boolean(errors.password)}
        />
        {errors.password && <FieldError>{errors.password.message}</FieldError>}
      </div>

      <div>
        <label className="text-sm font-semibold text-jwl-dark-green" htmlFor="confirmPassword">
          Confirm new password
        </label>
        <TextInput
          autoComplete="new-password"
          id="confirmPassword"
          type="password"
          {...register("confirmPassword")}
          aria-invalid={Boolean(errors.confirmPassword)}
        />
        {errors.confirmPassword && (
          <FieldError>{errors.confirmPassword.message}</FieldError>
        )}
      </div>

      {formError && (
        <Alert tone="error">
          {formError}
        </Alert>
      )}

      <Button
        className="w-full"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Updating..." : "Update password"}
      </Button>
    </form>
  );
}
