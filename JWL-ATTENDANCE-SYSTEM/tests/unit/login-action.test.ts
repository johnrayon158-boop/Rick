import { beforeEach, describe, expect, it, vi } from "vitest";
import { loginAction } from "@/app/(auth)/login/actions";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  recordAuditEvent: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("@/services/audit-logging", () => ({
  recordAuditEvent: mocks.recordAuditEvent,
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

const profileId = "10000000-0000-4000-8000-000000000004";

function loginForm(overrides: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("email", "staff@example.test");
  formData.set("password", "test-password");
  formData.set("next", "/attendance");
  for (const [name, value] of Object.entries(overrides)) {
    formData.set(name, value);
  }
  return formData;
}

describe("login Server Action", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    mocks.recordAuditEvent.mockReset().mockResolvedValue(undefined);
    mocks.redirect.mockClear();
  });

  it("rejects malformed credentials without contacting Supabase", async () => {
    await expect(
      loginAction(loginForm({ email: "not-an-email", password: "" })),
    ).rejects.toThrow("redirect:/login?error=invalid_input&next=%2Fattendance");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("authenticates, records the login audit event, and redirects safely", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: { user: { id: profileId } },
      error: null,
    });
    mocks.createClient.mockResolvedValue({
      auth: { signInWithPassword },
    });

    await expect(loginAction(loginForm())).rejects.toThrow(
      "redirect:/attendance",
    );

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "staff@example.test",
      password: "test-password",
    });
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "auth_login",
        actorProfileId: profileId,
        entityTable: "auth",
      }),
    );
  });

  it("audits invalid credentials and returns a safe login error", async () => {
    mocks.createClient.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { code: "invalid_credentials", status: 401 },
        }),
      },
    });

    await expect(loginAction(loginForm())).rejects.toThrow(
      "redirect:/login?error=invalid_credentials&next=%2Fattendance",
    );
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "auth_login_failed",
        entityTable: "auth",
      }),
    );
  });
});
