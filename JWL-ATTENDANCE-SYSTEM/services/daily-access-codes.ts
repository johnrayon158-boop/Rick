import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";

const centreSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  timezone: z.string(),
});

const dailyCodeSchema = z.object({
  code_id: z.uuid(),
  centre_id: z.uuid(),
  centre_name: z.string(),
  valid_on: z.iso.date(),
  valid_from: z.iso.datetime(),
  expires_at: z.iso.datetime(),
  encrypted_code: z.string(),
  issued: z.boolean().optional(),
});

export type DailyCodeCentre = z.infer<typeof centreSchema>;

export interface DailyAccessCode {
  id: string;
  centreId: string;
  centreName: string;
  validOn: string;
  expiresAt: string;
  code: string;
  issued: boolean;
}

function getEncryptionKey(): Buffer {
  const value = process.env.ATTENDANCE_CODE_ENCRYPTION_KEY;

  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error(
      "ATTENDANCE_CODE_ENCRYPTION_KEY must be configured as 64 hexadecimal characters.",
    );
  }

  return Buffer.from(value, "hex");
}

function createCodeCandidate() {
  const code = randomBytes(16).toString("hex").toUpperCase();
  const codeHash = createHash("sha256").update(code.toLowerCase()).digest("hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const encryptedCode = [
    "v1",
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");

  return { code, codeHash, encryptedCode };
}

function decryptCode(value: string): string {
  const [version, encodedIv, encodedTag, encodedCode, extra] = value.split(".");
  if (
    version !== "v1" ||
    !encodedIv ||
    !encodedTag ||
    !encodedCode ||
    extra !== undefined
  ) {
    throw new Error("Supabase returned an invalid encrypted attendance code.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(encodedIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));

  try {
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCode, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error(
      "The attendance code could not be decrypted. Verify the configured encryption key.",
    );
  }
}

function parseDailyCode(value: unknown): DailyAccessCode {
  const result = z.array(dailyCodeSchema).safeParse(value);
  if (!result.success || !result.data[0]) {
    throw new Error("Supabase returned invalid daily access code data.");
  }

  const row = result.data[0];
  return {
    id: row.code_id,
    centreId: row.centre_id,
    centreName: row.centre_name,
    validOn: row.valid_on,
    expiresAt: row.expires_at,
    code: decryptCode(row.encrypted_code),
    issued: row.issued ?? false,
  };
}

export async function getDailyCodeCentres(): Promise<DailyCodeCentre[]> {
  await requirePermission(APP_PERMISSIONS.MANAGE_DAILY_CODES);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("centres")
    .select("id, code, name, timezone")
    .eq("is_active", true)
    .order("name");

  if (error) throw error;

  const parsed = z.array(centreSchema).safeParse(data);
  if (!parsed.success) {
    throw new Error("Supabase returned invalid centre data for daily codes.");
  }

  return parsed.data;
}

export async function getOrIssueDailyAccessCode(
  centreId: string,
  regenerate = false,
): Promise<DailyAccessCode | null> {
  await requirePermission(APP_PERMISSIONS.MANAGE_DAILY_CODES);
  const supabase = await createClient();

  if (!regenerate) {
    const { data, error } = await supabase.rpc("get_daily_access_code", {
      p_centre_id: centreId,
    });

    if (error) throw error;
    const currentCode = z.array(dailyCodeSchema.omit({ issued: true })).safeParse(
      data,
    );

    if (!currentCode.success) {
      throw new Error("Supabase returned invalid current access code data.");
    }

    if (currentCode.data[0]) {
      return parseDailyCode(currentCode.data);
    }
  }

  const candidate = createCodeCandidate();
  const { data, error } = await supabase.rpc("issue_daily_access_code", {
    p_centre_id: centreId,
    p_code_hash: candidate.codeHash,
    p_encrypted_code: candidate.encryptedCode,
    p_regenerate: regenerate,
  });

  if (error) {
    if (
      error.code === "22023" &&
      error.message.includes("No active staff work schedule")
    ) {
      return null;
    }
    throw error;
  }

  return parseDailyCode(data);
}
