"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError, TextInput } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { getSafeRedirectPath } from "@/lib/auth/redirect";
import {
  loginSchema,
  type LoginFormValues,
} from "@/validators/auth";

function getSignInErrorMessage(error: { code?: string; status?: number }) {
  if (error.code === "email_not_confirmed") {
    return "Confirm your work email using the Supabase Auth email, then sign in again.";
  }

  if (error.code === "user_banned") {
    return "This account is inactive. Contact your JWL administrator.";
  }

  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return "Too many sign-in attempts. Wait a few minutes and try again.";
  }

  if (
    error.code === "invalid_credentials" ||
    error.status === 400 ||
    error.status === 401
  ) {
    return "Email or password is incorrect.";
  }

  return "Supabase Auth could not complete sign-in. Try again or contact your administrator.";
}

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
        setFormError(getSignInErrorMessage(error));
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
      setFormError(
        "Unable to reach Supabase Auth. Check the connection and Supabase URL, then try again.",
      );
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
        <label className="text-sm font-semibold text-jwl-dark-green" htmlFor="email">
          Work email
        </label>
        <TextInput
          autoComplete="email"
          id="email"
          type="email"
          {...register("email")}
          aria-invalid={Boolean(errors.email)}
        />
        {errors.email && <FieldError>{errors.email.message}</FieldError>}
      </div>

      <div>
        <div className="flex items-center justify-between gap-4">
          <label className="text-sm font-semibold text-jwl-dark-green" htmlFor="password">
            Password
          </label>
          <Link
            className="text-sm font-semibold text-jwl-green hover:text-jwl-dark-green"
            href="/forgot-password"
          >
            Forgot password?
          </Link>
        </div>
        <TextInput
          autoComplete="current-password"
          id="password"
          type="password"
          {...register("password")}
          aria-invalid={Boolean(errors.password)}
        />
        {errors.password && <FieldError>{errors.password.message}</FieldError>}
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
        {isSubmitting ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
