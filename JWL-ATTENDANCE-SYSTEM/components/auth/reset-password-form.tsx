"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { createClient } from "@/lib/supabase/client";
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from "@/validators/auth";

const fieldClassName =
  "mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100";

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
    return <p className="text-sm text-slate-600" role="status">Verifying reset link...</p>;
  }

  if (recoveryStatus === "unavailable") {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-amber-50 px-3 py-3 text-sm leading-6 text-amber-900" role="alert">
          This password reset link is invalid, expired, or already used.
        </p>
        <Link
          className="inline-flex text-sm font-semibold text-indigo-700 hover:text-indigo-900"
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
        <p className="rounded-lg bg-emerald-50 px-3 py-3 text-sm leading-6 text-emerald-900" role="status">
          Your password has been updated.
        </p>
        <Link
          className="inline-flex text-sm font-semibold text-indigo-700 hover:text-indigo-900"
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
        <label className="text-sm font-medium" htmlFor="password">
          New password
        </label>
        <input
          autoComplete="new-password"
          className={fieldClassName}
          id="password"
          type="password"
          {...register("password")}
          aria-invalid={Boolean(errors.password)}
        />
        {errors.password && (
          <p className="mt-1 text-sm text-red-700">{errors.password.message}</p>
        )}
      </div>

      <div>
        <label className="text-sm font-medium" htmlFor="confirmPassword">
          Confirm new password
        </label>
        <input
          autoComplete="new-password"
          className={fieldClassName}
          id="confirmPassword"
          type="password"
          {...register("confirmPassword")}
          aria-invalid={Boolean(errors.confirmPassword)}
        />
        {errors.confirmPassword && (
          <p className="mt-1 text-sm text-red-700">
            {errors.confirmPassword.message}
          </p>
        )}
      </div>

      {formError && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {formError}
        </p>
      )}

      <button
        className="w-full rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Updating..." : "Update password"}
      </button>
    </form>
  );
}
