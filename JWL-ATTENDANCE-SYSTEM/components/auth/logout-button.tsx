"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function LogoutButton() {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const logout = async () => {
    setErrorMessage(null);
    setIsLoading(true);

    try {
      const { error } = await createClient().auth.signOut();

      if (error) {
        setErrorMessage("Unable to sign out. Please try again.");
        setIsLoading(false);
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setErrorMessage("Unable to sign out. Please try again.");
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
        disabled={isLoading}
        onClick={logout}
        type="button"
      >
        {isLoading ? "Signing out..." : "Sign out"}
      </button>
      {errorMessage && (
        <p className="text-sm text-red-700" role="alert">{errorMessage}</p>
      )}
    </div>
  );
}
