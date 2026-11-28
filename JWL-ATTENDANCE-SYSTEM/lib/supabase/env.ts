import { z } from "zod";

const supabaseEnvironmentSchema = z.object({
  url: z.string().url(),
  publishableKey: z.string().min(1),
});

export function getSupabaseEnvironment() {
  const result = supabaseEnvironmentSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });

  if (!result.success) {
    const invalidVariables = result.error.issues
      .map((issue) => issue.path[0])
      .join(", ");

    throw new Error(
      `Missing or invalid Supabase environment variables: ${invalidVariables}.`,
    );
  }

  return result.data;
}
