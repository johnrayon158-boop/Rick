import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const resetUrl = new URL("/reset-password", request.url);
  const code = request.nextUrl.searchParams.get("code");

  if (!code) {
    resetUrl.searchParams.set("error", "link-invalid");
    return redirectWithoutCaching(resetUrl);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    resetUrl.searchParams.set("error", "link-invalid");
  }

  return redirectWithoutCaching(resetUrl);
}

function redirectWithoutCaching(url: URL) {
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
