import { createClient } from "npm:@supabase/supabase-js@2";
import {
  corsHeaders,
  fetchTeacherModulePermissions,
  getEnv,
  getPublishableKey,
  jsonResponse,
  normalizeUsername,
  toSyntheticEmail,
  toUserAccount,
  USERNAME_REGEX,
  type ProfileRow,
} from "../_shared/auth.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { ok: false, error: "Method not allowed.", code: "VALIDATION_ERROR" },
      405,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(
      { ok: false, error: "Invalid JSON payload.", code: "VALIDATION_ERROR" },
      400,
    );
  }

  const username = normalizeUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";

  if (!USERNAME_REGEX.test(username) || password.length === 0) {
    return jsonResponse(
      {
        ok: false,
        error: "Enter a valid username (3-32 chars) and password.",
        code: "VALIDATION_ERROR",
      },
      400,
    );
  }

  const supabaseUrl = getEnv("SUPABASE_URL");
  const serviceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: "Server auth configuration is missing.", code: "VALIDATION_ERROR" },
      500,
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, username, display_name, role, status, created_at")
    .eq("username", username)
    .maybeSingle<ProfileRow>();

  if (profileError) {
    return jsonResponse(
      { ok: false, error: "Unable to verify account.", code: "INVALID_CREDENTIALS" },
      500,
    );
  }

  if (!profile) {
    return jsonResponse(
      {
        ok: false,
        error: "Invalid username or password.",
        code: "INVALID_CREDENTIALS",
      },
      401,
    );
  }

  if (profile.status !== "active") {
    return jsonResponse(
      {
        ok: false,
        error: "This account is inactive. Contact an administrator to reactivate access.",
        code: "ACCOUNT_INACTIVE",
      },
      403,
    );
  }

  const { data: authLookup, error: authLookupError } = await admin.auth.admin
    .getUserById(profile.id);

  if (authLookupError || !authLookup.user) {
    return jsonResponse(
      {
        ok: false,
        error: "Invalid username or password.",
        code: "INVALID_CREDENTIALS",
      },
      401,
    );
  }

  if (
    authLookup.user.banned_until &&
    new Date(authLookup.user.banned_until).getTime() > Date.now()
  ) {
    return jsonResponse(
      {
        ok: false,
        error: "This account is inactive. Contact an administrator to reactivate access.",
        code: "ACCOUNT_INACTIVE",
      },
      403,
    );
  }

  const email = authLookup.user.email ?? toSyntheticEmail(profile.username);
  const authClient = createClient(supabaseUrl, getPublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: signInData, error: signInError } = await authClient.auth
    .signInWithPassword({
      email,
      password,
    });

  if (signInError || !signInData.session) {
    const msg = signInError?.message?.toLowerCase() ?? "";
    if (msg.includes("banned")) {
      return jsonResponse(
        {
          ok: false,
          error: "This account is inactive. Contact an administrator to reactivate access.",
          code: "ACCOUNT_INACTIVE",
        },
        403,
      );
    }
    return jsonResponse(
      {
        ok: false,
        error: "Invalid username or password.",
        code: "INVALID_CREDENTIALS",
      },
      401,
    );
  }

  const modulePermissions =
    profile.role === "teacher"
      ? await fetchTeacherModulePermissions(admin, profile.id)
      : undefined;

  return jsonResponse({
    ok: true,
    session: {
      accessToken: signInData.session.access_token,
      refreshToken: signInData.session.refresh_token,
      expiresIn: signInData.session.expires_in,
      expiresAt: signInData.session.expires_at,
    },
    profile: toUserAccount(profile, modulePermissions),
  });
});
