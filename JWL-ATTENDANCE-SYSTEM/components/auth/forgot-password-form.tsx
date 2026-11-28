"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError, TextInput } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from "@/validators/auth";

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
        <Alert tone="success">
          If an account exists for that address, a password reset link has been sent.
        </Alert>
        <Link
          className="inline-flex text-sm font-semibold text-jwl-green hover:text-jwl-dark-green"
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
        {isSubmitting ? "Sending..." : "Send reset link"}
      </Button>

      <Link
        className="block text-center text-sm font-semibold text-jwl-green hover:text-jwl-dark-green"
        href="/login"
      >
        Return to sign in
      </Link>
    </form>
  );
}
