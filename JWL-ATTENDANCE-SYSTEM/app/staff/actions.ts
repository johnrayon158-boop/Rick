"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { staffFormSchema } from "@/validators/staff";
import type { StaffActionState } from "@/types/staff";

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function staffFormValues(formData: FormData) {
  const staffId = formString(formData, "staffId");
  const email = formString(formData, "email");

  return {
    staffId: staffId || undefined,
    email: email || undefined,
    fullName: formString(formData, "fullName"),
    phone: formString(formData, "phone"),
    employeeNumber: formString(formData, "employeeNumber"),
    departmentId: formString(formData, "departmentId"),
    centreId: formString(formData, "centreId"),
    jobTitle: formString(formData, "jobTitle"),
    employmentStatus: formString(formData, "employmentStatus"),
    effectiveFrom: formString(formData, "effectiveFrom"),
    schedules: Array.from({ length: 7 }, (_, dayOfWeek) => {
      const enabled =
        formData.get(`schedule_${dayOfWeek}_enabled`) === "on";

      return {
        dayOfWeek,
        enabled,
        startTime: enabled
          ? formString(formData, `schedule_${dayOfWeek}_start`)
          : "",
        endTime: enabled
          ? formString(formData, `schedule_${dayOfWeek}_end`)
          : "",
        endsNextDay:
          enabled &&
          formData.get(`schedule_${dayOfWeek}_overnight`) === "on",
        unpaidBreakMinutes: enabled
          ? Number(formString(formData, `schedule_${dayOfWeek}_break`) || 0)
          : 0,
        gracePeriodMinutes: enabled
          ? Number(formString(formData, `schedule_${dayOfWeek}_grace`) || 0)
          : 0,
      };
    }),
  };
}

function validationState(error: z.ZodError): StaffActionState {
  const fieldErrors: Record<string, string> = {};

  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && field !== "schedules") {
      fieldErrors[field] ??= issue.message;
    }
  }

  return {
    error: error.issues[0]?.message ?? "Check the form and try again.",
    fieldErrors,
  };
}

function staffSaveError(error: { code?: string }) {
  if (error.code === "23505") {
    return "That staff ID or account is already in use.";
  }

  if (error.code === "23503") {
    return "The selected department, centre, or staff account is no longer available.";
  }

  if (error.code === "23514" || error.code === "22023") {
    return "Check the staff details and schedule, then try again.";
  }

  if (error.code === "42501") {
    return "You are not authorized to make this change.";
  }

  return "Unable to save the staff record. Please try again.";
}

function authRedirectUrl(): string | null {
  const siteUrl = z.url().safeParse(process.env.NEXT_PUBLIC_SITE_URL);

  if (!siteUrl.success) {
    return null;
  }

  return new URL("/auth/callback", siteUrl.data).toString();
}

export async function saveStaffAction(
  _previousState: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);

  const input = staffFormSchema.safeParse(staffFormValues(formData));
  if (!input.success) {
    return validationState(input.error);
  }

  const { data: values } = input;
  const supabase = await createClient();
  let invitedUserId: string | null = null;
  let admin: ReturnType<typeof createAdminClient> | null = null;

  if (!values.staffId) {
    const redirectTo = authRedirectUrl();

    if (!redirectTo) {
      return {
        error: "Set a valid NEXT_PUBLIC_SITE_URL before inviting staff.",
      };
    }

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return {
        error:
          "Staff invitations are not configured. Set the server-only SUPABASE_SERVICE_ROLE_KEY.",
      };
    }

    admin = createAdminClient();
    const { data: invitation, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(values.email!, {
        data: { full_name: values.fullName },
        redirectTo,
      });

    if (inviteError || !invitation.user) {
      if (inviteError) {
        console.error("Supabase staff invitation failed.", inviteError);
      }

      return {
        error:
          "Could not invite this account. Check the email address and whether it is already registered.",
      };
    }

    invitedUserId = invitation.user.id;

    if (values.employmentStatus === "inactive") {
      const { error: banError } = await admin.auth.admin.updateUserById(
        invitedUserId,
        { ban_duration: "876000h" },
      );

      if (banError) {
        console.error("Could not deactivate the new Supabase Auth account.", banError);
        const { error: cleanupError } =
          await admin.auth.admin.deleteUser(invitedUserId);

        if (cleanupError) {
          console.error(
            "Could not remove a partially provisioned inactive staff account.",
            cleanupError,
          );
          return {
            error:
              "The new account could not be deactivated or removed. Contact a system administrator.",
          };
        }

        return {
          error: "The invited Supabase Auth account could not be deactivated.",
        };
      }
    }
  }

  const scheduleRows = values.schedules
    .filter((schedule) => schedule.enabled)
    .map((schedule) => ({
      day_of_week: schedule.dayOfWeek,
      start_time: schedule.startTime,
      end_time: schedule.endTime,
      ends_next_day: schedule.endsNextDay,
      unpaid_break_minutes: schedule.unpaidBreakMinutes,
      grace_period_minutes: schedule.gracePeriodMinutes,
    }));

  const { data: staffId, error: saveError } = await supabase.rpc(
    "admin_save_staff_record_with_schedule_rules",
    {
      p_staff_id: values.staffId ?? null,
      p_profile_id: invitedUserId,
      p_employee_number: values.employeeNumber,
      p_department_id: values.departmentId,
      p_centre_id: values.centreId,
      p_job_title: values.jobTitle,
      p_full_name: values.fullName,
      p_phone: values.phone || null,
      p_employment_status: values.employmentStatus,
      p_effective_from: values.effectiveFrom,
      p_schedules: scheduleRows,
    },
  );

  if (saveError || typeof staffId !== "string") {
    if (saveError) {
      console.error("Supabase staff record save failed.", saveError);
    }

    if (invitedUserId && admin) {
      const { error: cleanupError } =
        await admin.auth.admin.deleteUser(invitedUserId);

      if (cleanupError) {
        console.error(
          "Failed to clean up an invited user after staff creation failed.",
          cleanupError,
        );
        return {
          error:
            "The staff record could not be saved and the invitation could not be removed. Contact a system administrator.",
        };
      }
    }

    return {
      error: saveError
        ? staffSaveError(saveError)
        : "The staff record could not be saved.",
    };
  }

  revalidatePath("/staff");
  revalidatePath(`/staff/${staffId}`);
  redirect(`/staff/${staffId}`);
}

const staffIdSchema = z.uuid();

export async function setStaffStatusAction(
  _previousState: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const staffId = staffIdSchema.safeParse(formString(formData, "staffId"));
  const status = z.enum(["active", "inactive"]).safeParse(
    formString(formData, "employmentStatus"),
  );

  if (!staffId.success || !status.success) {
    return { error: "Invalid staff status request." };
  }

  const supabase = await createClient();
  const { data: staff, error: staffError } = await supabase
    .from("staff")
    .select("id, profile_id, employment_status")
    .eq("id", staffId.data)
    .maybeSingle();

  if (staffError) throw staffError;
  if (!staff) return { error: "Staff record not found." };
  if (staff.employment_status === "terminated") {
    return { error: "Terminated staff accounts cannot be reactivated." };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      error:
        "Account activation is not configured. Set the server-only SUPABASE_SERVICE_ROLE_KEY.",
    };
  }

  const admin = createAdminClient();
  const authStatus = (employmentStatus: string) =>
    admin.auth.admin.updateUserById(staff.profile_id, {
      ban_duration: employmentStatus === "inactive" ? "876000h" : "none",
    });
  const { error: authStatusError } = await authStatus(status.data);

  if (authStatusError) {
    console.error("Supabase Auth account status update failed.", authStatusError);
    return { error: "The staff Auth account could not be updated." };
  }

  const { error } = await supabase.rpc("admin_set_staff_status", {
    p_staff_id: staffId.data,
    p_employment_status: status.data,
  });

  if (error) {
    console.error("Supabase staff status update failed.", error);
    const { error: rollbackError } = await authStatus(
      staff.employment_status === "inactive" ? "inactive" : "active",
    );

    if (rollbackError) {
      console.error(
        "Could not roll back the Auth status after the staff status update failed.",
        rollbackError,
      );
      return {
        error:
          "The staff record could not be updated and its Auth status may be out of sync. Contact a system administrator.",
      };
    }

    return { error: staffSaveError(error) };
  }

  revalidatePath("/staff");
  revalidatePath(`/staff/${staffId.data}`);
  return {
    success:
      status.data === "active"
        ? "Staff member activated."
        : "Staff member deactivated.",
  };
}

export async function requestPasswordResetAction(
  _previousState: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);

  const staffId = staffIdSchema.safeParse(formString(formData, "staffId"));
  const redirectTo = authRedirectUrl();

  if (!staffId.success) {
    return { error: "Invalid staff record." };
  }

  if (!redirectTo) {
    return {
      error: "Set a valid NEXT_PUBLIC_SITE_URL before sending reset links.",
    };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      error:
        "Password resets are not configured. Set the server-only SUPABASE_SERVICE_ROLE_KEY.",
    };
  }

  const supabase = await createClient();
  const { data: staff, error: staffError } = await supabase
    .from("staff")
    .select("id, profile_id")
    .eq("id", staffId.data)
    .maybeSingle();

  if (staffError) throw staffError;
  if (!staff) return { error: "Staff record not found." };

  const admin = createAdminClient();
  const { data: authUser, error: authError } =
    await admin.auth.admin.getUserById(staff.profile_id);

  if (authError) {
    console.error("Supabase Auth user lookup failed.", authError);
    return { error: "Unable to locate the staff member's Auth account." };
  }

  if (!authUser.user.email) {
    return { error: "This account does not have an email address." };
  }

  const { error: auditError } = await supabase.rpc(
    "audit_staff_password_reset_request",
    { p_staff_id: staff.id },
  );

  if (auditError) {
    console.error("Staff password reset audit failed.", auditError);
    return { error: "The password reset request could not be audited." };
  }

  const { error: resetError } = await supabase.auth.resetPasswordForEmail(
    authUser.user.email,
    { redirectTo },
  );

  if (resetError) {
    console.error("Supabase password reset email failed.", resetError);
    return {
      error: "The reset request was logged, but Supabase could not send the email.",
    };
  }

  revalidatePath(`/staff/${staff.id}`);
  return { success: "Password reset email sent." };
}
