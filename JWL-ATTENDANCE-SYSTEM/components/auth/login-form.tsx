import Link from "next/link";
import { loginAction } from "@/app/(auth)/login/actions";
import { LoginSubmitButton } from "@/components/auth/login-submit-button";
import { TextInput } from "@/components/ui/input";

export function LoginForm({ nextPath }: { nextPath: string | null }) {
  return (
    <form action={loginAction} className="space-y-5">
      <input name="next" type="hidden" value={nextPath ?? ""} />
      <div>
        <label
          className="text-sm font-semibold text-jwl-dark-green"
          htmlFor="email"
        >
          Work email
        </label>
        <TextInput
          autoComplete="email"
          id="email"
          name="email"
          required
          type="email"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-4">
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="password"
          >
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
          name="password"
          required
          type="password"
        />
      </div>
      <LoginSubmitButton />
    </form>
  );
}
