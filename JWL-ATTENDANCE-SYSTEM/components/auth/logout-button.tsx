"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
      <Button
        size="sm"
        variant="outline"
        disabled={isLoading}
        onClick={logout}
        type="button"
      >
        {isLoading ? "Signing out..." : "Sign out"}
      </Button>
      {errorMessage && (
        <Alert className="max-w-64" tone="error">{errorMessage}</Alert>
      )}
    </div>
  );
}
