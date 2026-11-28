import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { APP_ROLES, type AppRole } from "@/types/auth";
import { createClient } from "./server";
import { isUnauthenticatedAuthError } from "./session-errors";

const profileSchema = z.object({
  id: z.uuid(),
  role_id: z.uuid(),
  full_name: z.string(),
  phone: z.string().nullable(),
  avatar_storage_path: z.string().nullable(),
});

const roleSchema = z.enum(APP_ROLES);

const staffSchema = z.object({
  id: z.uuid(),
  employee_number: z.string(),
  job_title: z.string(),
  employment_status: z.enum(["active", "on_leave", "inactive", "terminated"]),
  department_id: z.uuid(),
  centre_id: z.uuid(),
});

const departmentSchema = z.object({
  code: z.string(),
  name: z.string(),
});

const centreSchema = z.object({
  code: z.string(),
  name: z.string(),
  timezone: z.string(),
});

export interface CurrentUserContext {
  profile: z.infer<typeof profileSchema>;
  role: AppRole;
  staff: (z.infer<typeof staffSchema> & {
    department: z.infer<typeof departmentSchema>;
    centre: z.infer<typeof centreSchema>;
  }) | null;
}

function parseRecord<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  resource: string,
): z.infer<TSchema> {
  const result = schema.safeParse(value);

  if (!result.success) {
    throw new Error(`Supabase returned invalid ${resource} data.`);
  }

  return result.data;
}

export const getCurrentUserContext = cache(
  async (): Promise<CurrentUserContext | null> => {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } =
      await supabase.auth.getClaims();

    if (claimsError) {
      if (isUnauthenticatedAuthError(claimsError)) {
        return null;
      }

      throw claimsError;
    }

    const userId = claimsData?.claims?.sub;

    if (typeof userId !== "string") {
      return null;
    }

    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .select("id, role_id, full_name, phone, avatar_storage_path")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (!profileData) {
      redirect("/login?error=profile_missing");
    }

    const profile = parseRecord(profileSchema, profileData, "profile");
    const { data: roleData, error: roleError } = await supabase
      .from("roles")
      .select("name")
      .eq("id", profile.role_id)
      .maybeSingle();

    if (roleError) {
      throw roleError;
    }

    if (!roleData) {
      throw new Error("The authenticated profile has no assigned application role.");
    }

    const role = parseRecord(
      z.object({ name: roleSchema }),
      roleData,
      "role",
    ).name;

    const { data: staffData, error: staffError } = await supabase
      .from("staff")
      .select("id, employee_number, job_title, employment_status, department_id, centre_id")
      .eq("profile_id", userId)
      .maybeSingle();

    if (staffError) {
      throw staffError;
    }

    if (!staffData) {
      return { profile, role, staff: null };
    }

    const staff = parseRecord(staffSchema, staffData, "staff");
    const [departmentResult, centreResult] = await Promise.all([
      supabase
        .from("departments")
        .select("code, name")
        .eq("id", staff.department_id)
        .maybeSingle(),
      supabase
        .from("centres")
        .select("code, name, timezone")
        .eq("id", staff.centre_id)
        .maybeSingle(),
    ]);

    if (departmentResult.error) {
      throw departmentResult.error;
    }

    if (centreResult.error) {
      throw centreResult.error;
    }

    if (!departmentResult.data || !centreResult.data) {
      throw new Error("The staff profile references a missing department or centre.");
    }

    return {
      profile,
      role,
      staff: {
        ...staff,
        department: parseRecord(departmentSchema, departmentResult.data, "department"),
        centre: parseRecord(centreSchema, centreResult.data, "centre"),
      },
    };
  },
);

export async function requireUserContext(
  allowedRoles?: readonly AppRole[],
): Promise<CurrentUserContext> {
  const context = await getCurrentUserContext();

  if (!context) {
    redirect("/login");
  }

  if (allowedRoles && !allowedRoles.includes(context.role)) {
    redirect("/dashboard");
  }

  return context;
}
