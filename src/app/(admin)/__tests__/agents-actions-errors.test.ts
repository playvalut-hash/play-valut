import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 2026-12-22: agent-management actions return {ok, error} instead of
 * throwing user-facing errors. Production redacts thrown server-action
 * messages, so a failed agent save reached the page as "Minified
 * React error #441" with the real reason hidden. These tests pin the
 * returned messages the page now displays.
 */

import { ADMIN_ROW, chainable, getUser, session } from "./mocks";

const updateUserById = vi.fn();
const createUser = vi.fn();
const deleteUser = vi.fn();

// admin_users answers queue: the requireSuperAdmin lookup first, then
// the action's own reads/writes in call order.
let adminUsersQueue: unknown[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

// The actions revalidate /admin/agents — a Next.js runtime concern,
// stubbed out so the actions' own logic is what gets tested.
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    auth: { admin: { updateUserById, createUser, deleteUser } },
    from: (table: string) => {
      if (table === "admin_users") {
        const next = adminUsersQueue.shift();
        return chainable(next ?? { data: ADMIN_ROW, error: null });
      }
      return chainable({ data: [], error: null });
    },
  }),
}));

import { createAgent, setAgentPermissions, updateAgent } from "../_actions";

const SELF = "11111111-1111-4111-8111-111111111111";
const AGENT = "22222222-2222-4222-8222-222222222222";
const OK = { data: [], error: null };
const PERMS = {
  player_block: true,
  chat_clear: false,
  player_delete: false,
  shortcuts_manage: false,
  password_reset: true,
};

describe("agent actions return displayable errors", () => {
  beforeEach(() => {
    getUser.mockReset();
    updateUserById.mockReset();
    createUser.mockReset();
    deleteUser.mockReset();
    session(SELF);
    adminUsersQueue = [];
  });

  it("updateAgent returns the minimum-length message for a short password", async () => {
    const res = await updateAgent(SELF, {
      id: AGENT,
      displayName: "Bilal",
      password: "short",
    });
    expect(res).toEqual({
      ok: false,
      error: "New password must be at least 8 characters",
    });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("updateAgent refuses self-edit with a displayable message", async () => {
    const res = await updateAgent(SELF, {
      id: SELF,
      displayName: "Super",
      password: "long-enough-1",
    });
    expect(res).toEqual({
      ok: false,
      error: "You cannot edit your own account here",
    });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("updateAgent surfaces the auth error when the password change fails", async () => {
    updateUserById.mockResolvedValue({
      error: { message: "Password is too weak" },
    });
    const res = await updateAgent(SELF, {
      id: AGENT,
      displayName: "Bilal",
      password: "long-enough-1",
    });
    expect(res).toEqual({ ok: false, error: "Password is too weak" });
  });

  it("updateAgent succeeds with a valid password", async () => {
    updateUserById.mockResolvedValue({ error: null });
    adminUsersQueue = [{ data: ADMIN_ROW, error: null }, OK];
    const res = await updateAgent(SELF, {
      id: AGENT,
      displayName: "Bilal",
      password: "long-enough-1",
    });
    expect(res).toEqual({ ok: true });
    expect(updateUserById).toHaveBeenCalledWith(AGENT, {
      password: "long-enough-1",
    });
  });

  it("createAgent returns the validation message for a bad email", async () => {
    const res = await createAgent(SELF, {
      email: "not-an-email",
      password: "long-enough-1",
      displayName: "New Agent",
    });
    expect(res).toEqual({ ok: false, error: "Enter a valid email" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("setAgentPermissions refuses the super admin with a displayable message", async () => {
    const res = await setAgentPermissions(SELF, SELF, PERMS);
    expect(res).toEqual({
      ok: false,
      error: "Super admin always has all permissions",
    });
  });

  it("setAgentPermissions succeeds for an agent target", async () => {
    adminUsersQueue = [
      { data: ADMIN_ROW, error: null },
      { data: { role: "agent" }, error: null },
      OK,
    ];
    const res = await setAgentPermissions(SELF, AGENT, PERMS);
    expect(res).toEqual({ ok: true });
  });
});
