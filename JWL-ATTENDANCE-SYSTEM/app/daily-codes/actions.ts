"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { getOrIssueDailyAccessCode } from "@/services/daily-access-codes";

export async function regenerateDailyAccessCodeAction(formData: FormData) {
  await requirePermission(APP_PERMISSIONS.MANAGE_DAILY_CODES);
  const centreId = z.uuid().parse(formData.get("centreId"));
  const code = await getOrIssueDailyAccessCode(centreId, true);

  if (!code) {
    redirect(`/daily-codes?centre=${encodeURIComponent(centreId)}&status=no-workday`);
  }

  revalidatePath("/daily-codes");
  redirect(
    `/daily-codes?centre=${encodeURIComponent(centreId)}&status=regenerated`,
  );
}
