"use server";

import { redirect } from "next/navigation";
import { getCurrentUserContext } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { recordAuditEvent } from "@/services/audit-logging";

export interface LogoutActionState {
  error?: string;
}

export async function logoutAction(
  _previousState: LogoutActionState,
  _formData: FormData,
): Promise<LogoutActionState> {
  void _previousState;
  void _formData;

  const user = await getCurrentUserContext();
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    return { error: "Unable to sign out. Please try again." };
  }

  if (user) {
    await recordAuditEvent({
      action: "auth_logout",
      actorProfileId: user.profile.id,
      entityTable: "auth",
      entityId: user.profile.id,
      metadata: { method: "user_initiated" },
    });
  }

  redirect("/login");
}
