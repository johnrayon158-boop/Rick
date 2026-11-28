import {
  createClient,
  type SupabaseClient,
} from "@supabase/supabase-js";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

type AutomationJob =
  | "prepare_daily_codes"
  | "process_attendance_exceptions"
  | "detect_missing_checkouts"
  | "send_end_of_day_reminders"
  | "send_hr_attendance_summaries";

interface Centre {
  id: string;
  timezone: string;
}

type AutomationDatabase = {
  public: {
    Tables: {
      centres: {
        Row: Centre & {
          [column: string]: unknown;
          is_active: boolean;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      daily_access_codes: {
        Row: {
          [column: string]: unknown;
          id: string;
          centre_id: string;
          valid_on: string;
          revoked_at: string | null;
          expires_at: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      issue_daily_access_code: {
        Args: {
          [parameter: string]: unknown;
          p_centre_id: string;
          p_code_hash: string;
          p_encrypted_code: string;
          p_regenerate?: boolean;
        };
        Returns: Array<{
          code_id: string;
          centre_id: string;
          centre_name: string;
          valid_on: string;
          valid_from: string;
          expires_at: string;
          encrypted_code: string;
          issued: boolean;
        }>;
      };
      process_attendance_exceptions: {
        Args: {
          [parameter: string]: unknown;
          p_as_of?: string;
          p_days_back?: number;
        };
        Returns: number;
      };
      detect_missing_checkouts: {
        Args: {
          [parameter: string]: unknown;
          p_as_of?: string;
          p_days_back?: number;
        };
        Returns: number;
      };
      send_end_of_day_reminders: {
        Args: { [parameter: string]: unknown; p_as_of?: string };
        Returns: number;
      };
      send_hr_attendance_summaries: {
        Args: { [parameter: string]: unknown; p_as_of?: string };
        Returns: number;
      };
    };
  };
};

type AutomationClient = SupabaseClient<AutomationDatabase>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", leftBytes),
    crypto.subtle.digest("SHA-256", rightBytes),
  ]);
  const leftHash = new Uint8Array(leftDigest);
  const rightHash = new Uint8Array(rightDigest);
  let difference = leftBytes.length ^ rightBytes.length;

  for (let index = 0; index < leftHash.length; index += 1) {
    difference |= leftHash[index] ^ rightHash[index];
  }

  return difference === 0;
}

function currentDateInTimezone(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function fromHex(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[\da-f]{64}$/i.test(value)) {
    throw new Error("Attendance code encryption key is invalid.");
  }
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function toBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function createCodeCandidate(encryptionKey: CryptoKey) {
  const randomBytes = crypto.getRandomValues(new Uint8Array(16));
  const code = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("").toUpperCase();
  const codeHashBytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code.toLowerCase()),
  );
  const codeHash = Array.from(new Uint8Array(codeHashBytes), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptedWithTag = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, tagLength: 128 },
      encryptionKey,
      new TextEncoder().encode(code),
    ),
  );
  const tagLength = 16;
  const encryptedCode = [
    "v1",
    toBase64Url(iv),
    toBase64Url(encryptedWithTag.slice(-tagLength)),
    toBase64Url(encryptedWithTag.slice(0, -tagLength)),
  ].join(".");

  return { codeHash, encryptedCode };
}

async function prepareDailyCodes(
  supabase: AutomationClient,
): Promise<{ issued: number; skipped: number }> {
  const encryptionKeyValue = Deno.env.get(
    "ATTENDANCE_CODE_ENCRYPTION_KEY",
  );
  if (!encryptionKeyValue) {
    throw new Error("Attendance code encryption key is not configured.");
  }

  const encryptionKey = await crypto.subtle.importKey(
    "raw",
    fromHex(encryptionKeyValue),
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const { data: centres, error: centresError } = await supabase
    .from("centres")
    .select("id, timezone")
    .eq("is_active", true);
  if (centresError) throw centresError;

  let issued = 0;
  let skipped = 0;
  const currentTime = new Date().toISOString();

  for (const centre of centres ?? []) {
    const validOn = currentDateInTimezone(centre.timezone);
    const { data: existingCode, error: existingError } = await supabase
      .from("daily_access_codes")
      .select("id")
      .eq("centre_id", centre.id)
      .eq("valid_on", validOn)
      .is("revoked_at", null)
      .gt("expires_at", currentTime)
      .maybeSingle();
    if (existingError) throw existingError;

    if (existingCode) {
      skipped += 1;
      continue;
    }

    const candidate = await createCodeCandidate(encryptionKey);
    const { data, error } = await supabase.rpc("issue_daily_access_code", {
      p_centre_id: centre.id,
      p_code_hash: candidate.codeHash,
      p_encrypted_code: candidate.encryptedCode,
      p_regenerate: false,
    });

    if (
      error?.code === "22023" &&
      error.message.includes("No active staff work schedule")
    ) {
      skipped += 1;
      continue;
    }
    if (error) throw error;

    const result = data?.[0];
    if (result?.issued) issued += 1;
    else skipped += 1;
  }

  return { issued, skipped };
}

async function runDatabaseJob(
  supabase: AutomationClient,
  job: Exclude<AutomationJob, "prepare_daily_codes">,
) {
  const asOf = new Date().toISOString();

  switch (job) {
    case "process_attendance_exceptions": {
      const { data, error } = await supabase.rpc(
        "process_attendance_exceptions",
        { p_as_of: asOf, p_days_back: 7 },
      );
      if (error) throw error;
      return { inserted: data ?? 0 };
    }
    case "detect_missing_checkouts": {
      const { data, error } = await supabase.rpc(
        "detect_missing_checkouts",
        { p_as_of: asOf, p_days_back: 7 },
      );
      if (error) throw error;
      return { inserted: data ?? 0 };
    }
    case "send_end_of_day_reminders": {
      const { data, error } = await supabase.rpc(
        "send_end_of_day_reminders",
        { p_as_of: asOf },
      );
      if (error) throw error;
      return { inserted: data ?? 0 };
    }
    case "send_hr_attendance_summaries": {
      const { data, error } = await supabase.rpc(
        "send_hr_attendance_summaries",
        { p_as_of: asOf },
      );
      if (error) throw error;
      return { inserted: data ?? 0 };
    }
  }
}

const allowedJobs: ReadonlySet<string> = new Set([
  "prepare_daily_codes",
  "process_attendance_exceptions",
  "detect_missing_checkouts",
  "send_end_of_day_reminders",
  "send_hr_attendance_summaries",
]);

function isAutomationJob(value: unknown): value is AutomationJob {
  return typeof value === "string" && allowedJobs.has(value);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const expectedSecret = Deno.env.get("AUTOMATION_JOB_SECRET");
  const authorization = request.headers.get("authorization") ?? "";
  const suppliedSecret = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  if (
    !expectedSecret ||
    !(await constantTimeEqual(suppliedSecret, expectedSecret))
  ) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "A valid JSON job request is required." }, 400);
  }

  if (
    payload === null ||
    typeof payload !== "object" ||
    !("job" in payload) ||
    !isAutomationJob(payload.job)
  ) {
    return jsonResponse({ error: "Unknown automation job." }, 400);
  }
  const job = payload.job;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Automation service is not configured." }, 500);
  }

  const supabase = createClient<AutomationDatabase>(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  try {
    const result =
      job === "prepare_daily_codes"
        ? await prepareDailyCodes(supabase)
        : await runDatabaseJob(supabase, job);
    return jsonResponse({ job, result });
  } catch (error) {
    console.error("Attendance automation job failed.", {
      job,
      error: error instanceof Error ? error.message : "Unknown job error.",
    });
    return jsonResponse({ error: "The automation job failed." }, 500);
  }
});
