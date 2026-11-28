import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getSupabaseEnvironment } from "./env";

const serviceRoleKeySchema = z.string().min(1);

export function createAdminClient() {
  const result = serviceRoleKeySchema.safeParse(
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );

  if (!result.success) {
    throw new Error(
      "Missing SUPABASE_SERVICE_ROLE_KEY for server-side Auth administration.",
    );
  }

  const { url } = getSupabaseEnvironment();

  return createClient(url, result.data, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
