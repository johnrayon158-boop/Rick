import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUnauthenticatedAuthError } from "@/lib/supabase/session-errors";

export async function GET() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const headers = { "Cache-Control": "private, no-store" };

  if (error && isUnauthenticatedAuthError(error)) {
    return NextResponse.json({ authenticated: false }, { headers });
  }

  if (error) {
    throw error;
  }

  return NextResponse.json(
    { authenticated: typeof data?.claims?.sub === "string" },
    { headers },
  );
}
