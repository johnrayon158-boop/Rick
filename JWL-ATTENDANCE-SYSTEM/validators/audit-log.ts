import { z } from "zod";

export const auditLogFiltersSchema = z
  .object({
    from: z.union([z.literal(""), z.iso.date()]).default(""),
    to: z.union([z.literal(""), z.iso.date()]).default(""),
    action: z.string().trim().max(60).default(""),
    entityTable: z.string().trim().max(60).default(""),
    actorProfileId: z.union([z.literal(""), z.uuid()]).default(""),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
  })
  .refine((filters) => !filters.from || !filters.to || filters.from <= filters.to, {
    message: "The start date must be on or before the end date.",
  });

export type AuditLogFiltersInput = z.input<typeof auditLogFiltersSchema>;
