"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { createClient } from "@/lib/supabase/client";
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from "@/validators/auth";

const fieldClassName =
  "mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100";

export function ForgotPasswordForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setFormError(null);

    try {
      const redirectTo = new URL("/auth/callback", window.location.origin);
      redirectTo.searchParams.set("next", "/reset-password");

      const { error } = await createClient().auth.resetPasswordForEmail(
        values.email,
        { redirectTo: redirectTo.toString() },
      );

      if (error) {
        setFormError("We couldn't send a reset link. Please try again later.");
        return;
      }

      setSubmitted(true);
    } catch {
      setFormError("Unable to request a reset link right now. Try again later.");
    }
  };

  if (submitted) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-emerald-50 px-3 py-3 text-sm leading-6 text-emerald-900" role="status">
          If an account exists for that address, a password reset link has been sent.
        </p>
        <Link
          className="inline-flex text-sm font-semibold text-indigo-700 hover:text-indigo-900"
          href="/login"
        >
          Return to sign in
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
        <label className="text-sm font-medium" htmlFor="email">
          Work email
        </label>
        <input
          autoComplete="email"
          className={fieldClassName}
          id="email"
          type="email"
          {...register("email")}
          aria-invalid={Boolean(errors.email)}
        />
        {errors.email && (
          <p className="mt-1 text-sm text-red-700">{errors.email.message}</p>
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
        {isSubmitting ? "Sending..." : "Send reset link"}
      </button>

      <Link
        className="block text-center text-sm font-medium text-indigo-700 hover:text-indigo-900"
        href="/login"
      >
        Return to sign in
      </Link>
    </form>
  );
}
