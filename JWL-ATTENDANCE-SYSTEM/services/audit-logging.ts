import "server-only";

import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

interface AuditEventInput {
  action: string;
  entityTable: string;
  entityId?: string;
  actorProfileId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent({
  action,
  entityTable,
  entityId = randomUUID(),
  actorProfileId = null,
  metadata = {},
}: AuditEventInput): Promise<void> {
  const requestHeaders = await headers();
  const forwardedIp = requestHeaders
    .get("x-forwarded-for")
    ?.split(",", 1)[0]
    ?.trim();
  const ipCandidate =
    requestHeaders.get("cf-connecting-ip") ??
    requestHeaders.get("x-real-ip") ??
    forwardedIp;
  const ipAddress =
    ipCandidate && isIP(ipCandidate) ? ipCandidate : null;
  const userAgent = requestHeaders.get("user-agent")?.slice(0, 1000) ?? null;

  const { error } = await createAdminClient()
    .from("audit_logs")
    .insert({
      actor_profile_id: actorProfileId,
      action,
      entity_table: entityTable,
      entity_id: entityId,
      metadata,
      ip_address: ipAddress,
      user_agent: userAgent,
    });

  if (error) {
    throw new Error(`Failed to write audit record: ${error.message}`);
  }
}
