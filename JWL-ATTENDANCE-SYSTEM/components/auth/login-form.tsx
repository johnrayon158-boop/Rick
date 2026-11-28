"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { createClient } from "@/lib/supabase/client";
import { getSafeRedirectPath } from "@/lib/auth/redirect";
import {
  loginSchema,
  type LoginFormValues,
} from "@/validators/auth";

const fieldClassName =
  "mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100";

export function LoginForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);

    try {
      const { error } = await createClient().auth.signInWithPassword(values);

      if (error) {
        setFormError("Email or password is incorrect.");
        return;
      }

      router.replace(
        getSafeRedirectPath(
          new URLSearchParams(window.location.search).get("next"),
          window.location.origin,
        ),
      );
      router.refresh();
    } catch {
      setFormError("Unable to sign in right now. Check your connection and try again.");
    }
  };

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

      <div>
        <div className="flex items-center justify-between gap-4">
          <label className="text-sm font-medium" htmlFor="password">
            Password
          </label>
          <Link
            className="text-sm font-medium text-indigo-700 hover:text-indigo-900"
            href="/forgot-password"
          >
            Forgot password?
          </Link>
        </div>
        <input
          autoComplete="current-password"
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
        {isSubmitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
