export interface AuditLogFilters {
  from: string;
  to: string;
  action: string;
  entityTable: string;
  actorProfileId: string;
  page: number;
}

export interface AuditLogEntry {
  id: string;
  actor_profile_id: string | null;
  actor_name: string | null;
  action: string;
  entity_table: string;
  entity_id: string;
  before_data: unknown;
  after_data: unknown;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface AuditLogPageData {
  entries: AuditLogEntry[];
  filters: AuditLogFilters;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}
