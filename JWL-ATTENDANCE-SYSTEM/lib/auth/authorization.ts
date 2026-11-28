import "server-only";

import { redirect } from "next/navigation";
import { hasPermission, type AppPermission } from "./permissions";
import { requireUserContext } from "@/lib/supabase/auth";

export async function requirePermission(permission: AppPermission) {
  const user = await requireUserContext();

  if (!hasPermission(user.role, permission)) {
    redirect("/dashboard");
  }

  return user;
}
