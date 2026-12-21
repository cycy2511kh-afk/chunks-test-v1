import { createClient } from "npm:@supabase/supabase-js@2";
import {
  corsHeaders,
  DEFAULT_TEACHER_MODULE_PERMISSIONS,
  fetchTeacherModulePermissions,
  getEnv,
  jsonResponse,
  normalizeUsername,
  parseModulePermissionsPatch,
  requireActiveAdmin,
  TEST_MODULE_KEYS,
  toSyntheticEmail,
  toUserAccount,
  USERNAME_REGEX,
  UUID_REGEX,
  type ModulePermissions,
  type ProfileRow,
} from "../_shared/auth.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
  }

  const supabaseUrl = getEnv("SUPABASE_URL");
  const serviceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: "Server auth configuration is missing." },
      500,
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const authCheck = await requireActiveAdmin(req, admin);
  if ("error" in authCheck) {
    return authCheck.error;
  }
  const { caller } = authCheck;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "createAccount") {
    const username = normalizeUsername(body.username);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = body.role === "admin" || body.role === "teacher" ? body.role : null;

    if (!USERNAME_REGEX.test(username)) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Username must be 3-32 characters, start with a letter or number, and contain only lowercase letters, numbers, '.', '_', or '-'.",
        },
        400,
      );
    }

    if (!name) {
      return jsonResponse(
        { ok: false, error: "Display name is required." },
        400,
      );
    }

    if (password.length < 6) {
      return jsonResponse(
        { ok: false, error: "Password must be at least 6 characters." },
        400,
      );
    }

    if (!role) {
      return jsonResponse(
        { ok: false, error: "Role must be 'admin' or 'teacher'." },
        400,
      );
    }

    let initialTeacherPermissions: ModulePermissions = {
      ...DEFAULT_TEACHER_MODULE_PERMISSIONS,
    };

    if (role === "teacher" && body.modulePermissions !== undefined) {
      const parsed = parseModulePermissionsPatch(body.modulePermissions, false);
      if (!parsed.ok) {
        return jsonResponse({ ok: false, error: parsed.error }, 400);
      }
      initialTeacherPermissions = {
        ...DEFAULT_TEACHER_MODULE_PERMISSIONS,
        ...parsed.patch,
      };
    }

    const { data: existing } = await admin
      .from("profiles")
      .select("id")
      .eq("username", username)
      .maybeSingle();

    if (existing) {
      return jsonResponse(
        { ok: false, error: "Username is already in use." },
        409,
      );
    }

    const { data: createdAuth, error: createAuthError } = await admin.auth.admin
      .createUser({
        email: toSyntheticEmail(username),
        password,
        email_confirm: true,
        user_metadata: { username, display_name: name },
        app_metadata: { role },
      });

    if (createAuthError || !createdAuth.user) {
      return jsonResponse(
        {
          ok: false,
          error: createAuthError?.message ?? "Failed to create auth user.",
        },
        400,
      );
    }

    const { data: insertedProfile, error: insertProfileError } = await admin
      .from("profiles")
      .insert({
        id: createdAuth.user.id,
        username,
        display_name: name,
        role,
        status: "active",
      })
      .select("id, username, display_name, role, status, created_at")
      .single<ProfileRow>();

    if (insertProfileError || !insertedProfile) {
      await admin.auth.admin.deleteUser(createdAuth.user.id);
      const isConflict = insertProfileError?.code === "23505";
      return jsonResponse(
        {
          ok: false,
          error: isConflict
            ? "Username is already in use."
            : (insertProfileError?.message ?? "Failed to create profile."),
        },
        isConflict ? 409 : 400,
      );
    }

    if (role === "teacher") {
      const seedRows = TEST_MODULE_KEYS.map((moduleKey) => ({
        teacher_id: insertedProfile.id,
        module_key: moduleKey,
        enabled: initialTeacherPermissions[moduleKey],
        updated_by: caller.id,
      }));

      const { error: seedError } = await admin
        .from("teacher_module_permissions")
        .upsert(seedRows, { onConflict: "teacher_id,module_key" });

      if (seedError) {
        await admin.auth.admin.deleteUser(createdAuth.user.id);
        return jsonResponse(
          {
            ok: false,
            error:
              seedError.message ??
              "Failed to initialize teacher module permissions.",
          },
          500,
        );
      }

      return jsonResponse({
        ok: true,
        account: toUserAccount(insertedProfile, initialTeacherPermissions),
      });
    }

    return jsonResponse({
      ok: true,
      account: toUserAccount(insertedProfile),
    });
  }

  if (action === "toggleStatus") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const status =
      body.status === "active" || body.status === "inactive" ? body.status : null;

    if (!UUID_REGEX.test(userId) || !status) {
      return jsonResponse(
        { ok: false, error: "Valid userId and status ('active' | 'inactive') are required." },
        400,
      );
    }

    if (userId === caller.id && status === "inactive") {
      return jsonResponse(
        {
          ok: false,
          error: "You cannot deactivate your own active admin account.",
        },
        400,
      );
    }

    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id, username, display_name, role, status, created_at")
      .eq("id", userId)
      .maybeSingle<ProfileRow>();

    if (targetError || !target) {
      return jsonResponse({ ok: false, error: "Account not found." }, 404);
    }

    const nextBanDuration = status === "inactive" ? "876000h" : "none";
    const prevBanDuration = target.status === "inactive" ? "876000h" : "none";

    const { error: banError } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: nextBanDuration,
    });

    if (banError) {
      return jsonResponse(
        { ok: false, error: banError.message ?? "Failed to update auth status." },
        400,
      );
    }

    const { data: updatedProfile, error: updateError } = await admin
      .from("profiles")
      .update({ status })
      .eq("id", userId)
      .select("id, username, display_name, role, status, created_at")
      .single<ProfileRow>();

    if (updateError || !updatedProfile) {
      await admin.auth.admin.updateUserById(userId, {
        ban_duration: prevBanDuration,
      });
      return jsonResponse(
        { ok: false, error: updateError?.message ?? "Failed to update profile status." },
        400,
      );
    }

    const modulePermissions =
      updatedProfile.role === "teacher"
        ? await fetchTeacherModulePermissions(admin, userId)
        : undefined;

    return jsonResponse({
      ok: true,
      account: toUserAccount(updatedProfile, modulePermissions),
    });
  }

  if (action === "updateModulePermissions") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!UUID_REGEX.test(userId)) {
      return jsonResponse(
        { ok: false, error: "Valid userId is required." },
        400,
      );
    }

    const parsed = parseModulePermissionsPatch(body.modulePermissions, true);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, 400);
    }

    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id, username, display_name, role, status, created_at")
      .eq("id", userId)
      .maybeSingle<ProfileRow>();

    if (targetError || !target) {
      return jsonResponse({ ok: false, error: "Account not found." }, 404);
    }

    if (target.role === "admin") {
      return jsonResponse(
        { ok: false, error: "Admin accounts always have full access." },
        400,
      );
    }

    const upsertRows = Object.entries(parsed.patch).map(([moduleKey, enabled]) => ({
      teacher_id: userId,
      module_key: moduleKey,
      enabled,
      updated_by: caller.id,
    }));

    const { error: upsertError } = await admin
      .from("teacher_module_permissions")
      .upsert(upsertRows, { onConflict: "teacher_id,module_key" });

    if (upsertError) {
      return jsonResponse(
        {
          ok: false,
          error: upsertError.message ?? "Failed to update module permissions.",
        },
        400,
      );
    }

    const permissions = await fetchTeacherModulePermissions(admin, userId);

    return jsonResponse({
      ok: true,
      account: toUserAccount(target, permissions),
    });
  }

  if (action === "resetPassword") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (!UUID_REGEX.test(userId)) {
      return jsonResponse(
        { ok: false, error: "Valid userId is required." },
        400,
      );
    }

    if (newPassword.length < 6) {
      return jsonResponse(
        { ok: false, error: "New password must be at least 6 characters." },
        400,
      );
    }

    const { data: target, error: targetError } = await admin
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();

    if (targetError || !target) {
      return jsonResponse({ ok: false, error: "Account not found." }, 404);
    }

    const { error: updatePwError } = await admin.auth.admin.updateUserById(
      userId,
      { password: newPassword },
    );

    if (updatePwError) {
      return jsonResponse(
        { ok: false, error: updatePwError.message ?? "Failed to reset password." },
        400,
      );
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse(
    { ok: false, error: "Unsupported action." },
    400,
  );
});
