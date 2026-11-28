import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";

const locationSettingsSchema = z.object({
  enabled: z.boolean(),
  outside_behavior: z.enum(["prevent", "flag"]),
});

const centreSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string(),
});

const workplaceLocationSchema = z.object({
  centre_id: z.uuid(),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  radius_meters: z.coerce.number().int().min(25).max(5000),
});

export async function getWorkplaceLocationSettings() {
  await requirePermission(APP_PERMISSIONS.MANAGE_SETTINGS);
  const supabase = await createClient();
  const [centresResult, settingResult, locationsResult] = await Promise.all([
    supabase
      .from("centres")
      .select("id, name, code")
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("system_settings")
      .select("setting_value")
      .eq("setting_key", "attendance.location_verification")
      .maybeSingle(),
    supabase
      .from("workplace_locations")
      .select("centre_id, latitude, longitude, radius_meters"),
  ]);

  if (centresResult.error) throw centresResult.error;
  if (settingResult.error) throw settingResult.error;
  if (locationsResult.error) throw locationsResult.error;

  const centres = z.array(centreSchema).safeParse(centresResult.data);
  if (!centres.success) {
    throw new Error("Supabase returned invalid active centre data.");
  }

  const settings = settingResult.data
    ? locationSettingsSchema.safeParse(settingResult.data.setting_value)
    : undefined;
  if (settings && !settings.success) {
    throw new Error("Supabase returned invalid workplace location settings.");
  }

  const locations = z.array(workplaceLocationSchema).safeParse(
    locationsResult.data,
  );
  if (!locations.success) {
    throw new Error("Supabase returned invalid workplace locations.");
  }

  return {
    settings: settings?.success
      ? settings.data
      : { enabled: false, outside_behavior: "prevent" as const },
    centres: centres.data,
    locations: new Map(
      locations.data.map((location) => [location.centre_id, location]),
    ),
  };
}
