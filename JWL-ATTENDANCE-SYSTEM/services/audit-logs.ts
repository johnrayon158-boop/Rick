import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import type {
  AuditLogEntry,
  AuditLogFilters,
  AuditLogPageData,
} from "@/types/audit-log";

const pageSize = 50;

const auditLogSchema = z.object({
  id: z.uuid(),
  actor_profile_id: z.uuid().nullable(),
  action: z.string(),
  entity_table: z.string(),
  entity_id: z.uuid(),
  before_data: z.unknown().nullable(),
  after_data: z.unknown().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  ip_address: z.string().nullable(),
  user_agent: z.string().nullable(),
  created_at: z.iso.datetime(),
});

const profileSchema = z.object({
  id: z.uuid(),
  full_name: z.string(),
});

export async function getAuditLogPage(
  filters: AuditLogFilters,
): Promise<AuditLogPageData> {
  await requirePermission(APP_PERMISSIONS.VIEW_AUDIT_LOGS);

  const supabase = await createClient();
  const offset = (filters.page - 1) * pageSize;
  let query = supabase
    .from("audit_logs")
    .select(
      "id, actor_profile_id, action, entity_table, entity_id, before_data, after_data, metadata, ip_address, user_agent, created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (filters.from) {
    query = query.gte("created_at", `${filters.from}T00:00:00.000Z`);
  }
  if (filters.to) {
    const dayAfter = new Date(`${filters.to}T00:00:00.000Z`);
    dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
    query = query.lt("created_at", dayAfter.toISOString());
  }
  if (filters.action) query = query.eq("action", filters.action);
  if (filters.entityTable) {
    query = query.eq("entity_table", filters.entityTable);
  }
  if (filters.actorProfileId) {
    query = query.eq("actor_profile_id", filters.actorProfileId);
  }

  const { data, error, count } = await query;
  if (error) throw error;

  const parsedRows = z.array(auditLogSchema).safeParse(data);
  if (!parsedRows.success) {
    throw new Error("Supabase returned invalid audit log data.");
  }

  const actorIds = [
    ...new Set(
      parsedRows.data
        .map((row) => row.actor_profile_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const profileResult =
    actorIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", actorIds)
      : { data: [], error: null };

  if (profileResult.error) throw profileResult.error;
  const parsedProfiles = z.array(profileSchema).safeParse(profileResult.data);
  if (!parsedProfiles.success) {
    throw new Error("Supabase returned invalid audit actor data.");
  }

  const actorNames = new Map(
    parsedProfiles.data.map((profile) => [profile.id, profile.full_name]),
  );
  const entries: AuditLogEntry[] = parsedRows.data.map((row) => ({
    ...row,
    actor_name: row.actor_profile_id
      ? (actorNames.get(row.actor_profile_id) ?? "Former or unavailable user")
      : null,
  }));
  const totalCount = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    entries,
    filters,
    page: filters.page,
    pageSize,
    totalCount,
    totalPages,
  };
}
