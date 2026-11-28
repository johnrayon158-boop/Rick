"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";

const locationSchema = z.object({
  centre_id: z.uuid(),
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
  radius_meters: z.coerce.number().int().min(25).max(5000),
});

function getField(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function saveWorkplaceLocationSettings(formData: FormData) {
  await requirePermission(APP_PERMISSIONS.MANAGE_SETTINGS);

  const outsideBehavior = z.enum(["prevent", "flag"]).safeParse(
    getField(formData, "outsideBehavior"),
  );
  if (!outsideBehavior.success) {
    redirect("/settings?status=invalid-settings");
  }

  const supabase = await createClient();
  const { data: centres, error: centresError } = await supabase
    .from("centres")
    .select("id")
    .eq("is_active", true);
  if (centresError) throw centresError;

  const locations = [];
  for (const centre of centres) {
    const latitude = getField(formData, `latitude-${centre.id}`);
    const longitude = getField(formData, `longitude-${centre.id}`);
    const radiusMeters = getField(formData, `radius-${centre.id}`);

    if (!latitude && !longitude) continue;

    const location = locationSchema.safeParse({
      centre_id: centre.id,
      latitude,
      longitude,
      radius_meters: radiusMeters,
    });
    if (!location.success) {
      redirect("/settings?status=invalid-location");
    }
    locations.push(location.data);
  }

  const enabled = formData.get("locationEnabled") === "on";
  if (enabled && locations.length !== centres.length) {
    redirect("/settings?status=missing-location");
  }

  const { error } = await supabase.rpc("admin_save_location_verification", {
    p_enabled: enabled,
    p_outside_behavior: outsideBehavior.data,
    p_locations: locations,
  });
  if (error) {
    if (error.code === "22023") {
      redirect("/settings?status=invalid-location");
    }
    throw error;
  }

  revalidatePath("/settings");
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  redirect("/settings?status=saved");
}
