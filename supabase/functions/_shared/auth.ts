import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

export function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TEST_MODULE_KEYS = [
  "green_test",
  "red_test",
  "blue_test",
] as const;

export type TestModuleKey = (typeof TEST_MODULE_KEYS)[number];
export type ModulePermissions = Record<TestModuleKey, boolean>;

export const DEFAULT_TEACHER_MODULE_PERMISSIONS: ModulePermissions = {
  green_test: false,
  red_test: false,
  blue_test: false,
};

export const ADMIN_MODULE_PERMISSIONS: ModulePermissions = {
  green_test: true,
  red_test: true,
  blue_test: true,
};

export function normalizeUsername(raw: unknown): string {
  return String(raw ?? "").normalize("NFKC").trim().toLowerCase();
}

export function toSyntheticEmail(username: string): string {
  return `${username}@chunks.local`;
}

export interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  role: "admin" | "teacher";
  status: "active" | "inactive";
  created_at: string;
}

export function normalizeModulePermissions(
  role: "admin" | "teacher",
  raw?: Partial<ModulePermissions> | null,
): ModulePermissions {
  if (role === "admin") {
    return { ...ADMIN_MODULE_PERMISSIONS };
  }
  return {
    green_test: Boolean(raw?.green_test),
    red_test: Boolean(raw?.red_test),
    blue_test: Boolean(raw?.blue_test),
  };
}

export function parseModulePermissionsPatch(
  raw: unknown,
  requireAtLeastOne = true,
):
  | { ok: true; patch: Partial<ModulePermissions> }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "modulePermissions must be an object." };
  }

  const record = raw as Record<string, unknown>;
  const patch: Partial<ModulePermissions> = {};

  for (const [key, value] of Object.entries(record)) {
    if (!(TEST_MODULE_KEYS as readonly string[]).includes(key)) {
      return {
        ok: false,
        error: `Unknown module key '${key}'. Allowed keys: ${TEST_MODULE_KEYS.join(", ")}.`,
      };
    }
    if (typeof value !== "boolean") {
      return {
        ok: false,
        error: `Module permission '${key}' must be a boolean.`,
      };
    }
    patch[key as TestModuleKey] = value;
  }

  if (requireAtLeastOne && Object.keys(patch).length === 0) {
    return {
      ok: false,
      error: "Provide at least one valid module permission ('green_test', 'red_test', 'blue_test').",
    };
  }

  return { ok: true, patch };
}

export async function fetchTeacherModulePermissions(
  admin: SupabaseClient,
  teacherId: string,
): Promise<ModulePermissions> {
  const { data, error } = await admin
    .from("teacher_module_permissions")
    .select("module_key, enabled")
    .eq("teacher_id", teacherId);

  if (error || !Array.isArray(data)) {
    return { ...DEFAULT_TEACHER_MODULE_PERMISSIONS };
  }

  const perms: ModulePermissions = { ...DEFAULT_TEACHER_MODULE_PERMISSIONS };
  for (const row of data) {
    const key = (row as { module_key?: unknown }).module_key;
    const enabled = (row as { enabled?: unknown }).enabled;
    if (
      typeof key === "string" &&
      (TEST_MODULE_KEYS as readonly string[]).includes(key)
    ) {
      perms[key as TestModuleKey] = Boolean(enabled);
    }
  }
  return perms;
}

export function toUserAccount(
  row: ProfileRow,
  modulePermissions?: Partial<ModulePermissions> | null,
) {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    modulePermissions: normalizeModulePermissions(row.role, modulePermissions),
  };
}

export async function requireActiveAdmin(
  req: Request,
  admin: SupabaseClient,
): Promise<{ caller: ProfileRow } | { error: Response }> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    return {
      error: jsonResponse(
        { ok: false, error: "Missing Authorization bearer token." },
        401,
      ),
    };
  }

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) {
    return {
      error: jsonResponse(
        { ok: false, error: "Invalid or expired session." },
        401,
      ),
    };
  }

  if (
    authData.user.banned_until &&
    new Date(authData.user.banned_until).getTime() > Date.now()
  ) {
    return {
      error: jsonResponse({ ok: false, error: "Account is inactive." }, 403),
    };
  }

  const { data: caller, error: callerError } = await admin
    .from("profiles")
    .select("id, username, display_name, role, status, created_at")
    .eq("id", authData.user.id)
    .maybeSingle<ProfileRow>();

  if (callerError || !caller || caller.status !== "active") {
    return {
      error: jsonResponse({ ok: false, error: "Account is inactive." }, 403),
    };
  }

  if (caller.role !== "admin") {
    return {
      error: jsonResponse(
        { ok: false, error: "Admin privileges required." },
        403,
      ),
    };
  }

  return { caller };
}

export function getEnv(name: string): string | undefined {
  const value = Deno.env.get(name)?.trim();
  return value || undefined;
}

export function getPublishableKey(): string {
  const dictRaw = getEnv("SUPABASE_PUBLISHABLE_KEYS");
  if (dictRaw) {
    try {
      const parsed = JSON.parse(dictRaw) as Record<string, string>;
      const first = parsed.default ?? Object.values(parsed)[0];
      if (first) return first;
    } catch {
      // Ignore malformed JSON dictionary and fall through to single key env vars.
    }
  }
  const key = getEnv("SUPABASE_ANON_KEY") ?? getEnv("SUPABASE_PUBLISHABLE_KEY");
  if (!key) {
    throw new Error("Missing SUPABASE_ANON_KEY or publishable key");
  }
  return key;
}
