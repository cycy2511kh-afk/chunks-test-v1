import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  corsHeaders,
  getEnv,
  jsonResponse,
  requireActiveAdmin,
  UUID_REGEX,
} from "../_shared/auth.ts";

const ALLOWED_TARGET_TYPES = [
  "test_intro",
  "test_endtro",
  "session_intro",
] as const;
type NarrationTargetType = (typeof ALLOWED_TARGET_TYPES)[number];

const ALLOWED_AUDIO_SOURCE_MODES = ["tts", "custom_upload"] as const;
type NarrationAudioSourceMode = (typeof ALLOWED_AUDIO_SOURCE_MODES)[number];

const SESSION_INTRO_KEY_REGEX = /^(mode_[1-8]|level_([1-9]|1[0-9]|2[0-4]))$/;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "audio/mp4",
  "audio/aac",
  "audio/x-m4a",
]);

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

interface JoinedAsset {
  public_url?: string | null;
  text_sha256?: string | null;
}

interface RawPackageConfigRow {
  id: string;
  package_id: string;
  target_type: NarrationTargetType;
  level_or_mode_key: string | null;
  enabled: boolean;
  audio_source_mode: NarrationAudioSourceMode;
  custom_text_en: string | null;
  custom_text_vi: string | null;
  audio_asset_id_en: string | null;
  text_sha256_en: string | null;
  audio_asset_id_vi: string | null;
  text_sha256_vi: string | null;
  updated_at: string;
  asset_en?: JoinedAsset | JoinedAsset[] | null;
  asset_vi?: JoinedAsset | JoinedAsset[] | null;
}

interface RawSessionOverrideRow {
  id: string;
  session_id: string;
  target_type: NarrationTargetType;
  level_or_mode_key: string | null;
  enabled: boolean;
  audio_source_mode: NarrationAudioSourceMode;
  custom_text_en: string | null;
  custom_text_vi: string | null;
  audio_asset_id_en: string | null;
  text_sha256_en: string | null;
  audio_asset_id_vi: string | null;
  text_sha256_vi: string | null;
  updated_at: string;
  asset_en?: JoinedAsset | JoinedAsset[] | null;
  asset_vi?: JoinedAsset | JoinedAsset[] | null;
}

function unwrapJoinedAsset(
  raw: JoinedAsset | JoinedAsset[] | null | undefined,
): JoinedAsset | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function mapPackageConfig(row: RawPackageConfigRow) {
  const assetEn = unwrapJoinedAsset(row.asset_en);
  const assetVi = unwrapJoinedAsset(row.asset_vi);
  return {
    id: row.id,
    scope: "package" as const,
    packageId: row.package_id,
    targetType: row.target_type,
    levelOrModeKey: row.level_or_mode_key,
    enabled: row.enabled,
    audioSourceMode: row.audio_source_mode,
    customTextEn: row.custom_text_en ?? "",
    customTextVi: row.custom_text_vi ?? "",
    audioAssetIdEn: row.audio_asset_id_en,
    audioUrlEn: assetEn?.public_url ?? null,
    textSha256En: row.text_sha256_en,
    assetSha256En: assetEn?.text_sha256 ?? null,
    audioAssetIdVi: row.audio_asset_id_vi,
    audioUrlVi: assetVi?.public_url ?? null,
    textSha256Vi: row.text_sha256_vi,
    assetSha256Vi: assetVi?.text_sha256 ?? null,
    updatedAt: row.updated_at,
  };
}

function mapSessionOverride(row: RawSessionOverrideRow) {
  const assetEn = unwrapJoinedAsset(row.asset_en);
  const assetVi = unwrapJoinedAsset(row.asset_vi);
  return {
    id: row.id,
    scope: "session" as const,
    sessionId: row.session_id,
    targetType: row.target_type,
    levelOrModeKey: row.level_or_mode_key,
    enabled: row.enabled,
    audioSourceMode: row.audio_source_mode,
    customTextEn: row.custom_text_en ?? "",
    customTextVi: row.custom_text_vi ?? "",
    audioAssetIdEn: row.audio_asset_id_en,
    audioUrlEn: assetEn?.public_url ?? null,
    textSha256En: row.text_sha256_en,
    assetSha256En: assetEn?.text_sha256 ?? null,
    audioAssetIdVi: row.audio_asset_id_vi,
    audioUrlVi: assetVi?.public_url ?? null,
    textSha256Vi: row.text_sha256_vi,
    assetSha256Vi: assetVi?.text_sha256 ?? null,
    updatedAt: row.updated_at,
  };
}

async function computeSha256Hex(text: string): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const bytes = new TextEncoder().encode(trimmed);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeIdentifier(raw: unknown, fallback: string): string {
  const base = String(raw ?? "")
    .replaceAll("..", "")
    .replaceAll("/", "_")
    .replaceAll("\\", "_")
    .trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "");
  return (safe || fallback).slice(0, 120);
}

function decodeBase64Audio(
  raw: string,
): { ok: true; bytes: Uint8Array } | { ok: false; error: string; status: number } {
  const stripped = raw.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  if (!stripped) {
    return { ok: false, error: "Audio data is empty.", status: 400 };
  }

  // Quick pre-check before allocating full buffer (~4/3 expansion)
  const estimatedBytes = Math.floor((stripped.length * 3) / 4);
  if (estimatedBytes > MAX_UPLOAD_BYTES + 4) {
    return {
      ok: false,
      error: "Audio file exceeds maximum allowed size of 10 MB.",
      status: 413,
    };
  }

  let binary: string;
  try {
    binary = atob(stripped);
  } catch {
    return { ok: false, error: "Invalid base64 audio payload.", status: 400 };
  }

  if (binary.length === 0) {
    return { ok: false, error: "Audio file is empty.", status: 400 };
  }

  if (binary.length > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: "Audio file exceeds maximum allowed size of 10 MB.",
      status: 413,
    };
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { ok: true, bytes };
}

interface ParsedNarrationFields {
  targetType: NarrationTargetType;
  levelOrModeKey: string | null;
  enabled: boolean;
  audioSourceMode: NarrationAudioSourceMode;
  customTextEn: string;
  customTextVi: string;
  audioAssetIdEn: string | null;
  audioAssetIdVi: string | null;
}

function parseNarrationFields(
  body: Record<string, unknown>,
): { ok: true; fields: ParsedNarrationFields } | { ok: false; error: string } {
  const targetType = body.targetType;
  if (
    typeof targetType !== "string" ||
    !(ALLOWED_TARGET_TYPES as readonly string[]).includes(targetType)
  ) {
    return {
      ok: false,
      error: "targetType must be 'test_intro', 'test_endtro', or 'session_intro'.",
    };
  }

  const rawKey =
    body.levelOrModeKey === undefined || body.levelOrModeKey === null
      ? null
      : typeof body.levelOrModeKey === "string"
        ? body.levelOrModeKey.trim() || null
        : "__invalid__";

  if (rawKey === "__invalid__") {
    return { ok: false, error: "levelOrModeKey must be a string or null." };
  }

  if (
    (targetType === "test_intro" || targetType === "test_endtro") &&
    rawKey !== null
  ) {
    return {
      ok: false,
      error: `levelOrModeKey must be null for '${targetType}'.`,
    };
  }

  if (
    targetType === "session_intro" &&
    (!rawKey || !SESSION_INTRO_KEY_REGEX.test(rawKey))
  ) {
    return {
      ok: false,
      error:
        "levelOrModeKey for 'session_intro' must match 'mode_1'..'mode_8' or 'level_1'..'level_24'.",
    };
  }

  if (typeof body.enabled !== "boolean") {
    return { ok: false, error: "enabled must be a boolean." };
  }

  const audioSourceMode = body.audioSourceMode;
  if (
    typeof audioSourceMode !== "string" ||
    !(ALLOWED_AUDIO_SOURCE_MODES as readonly string[]).includes(audioSourceMode)
  ) {
    return {
      ok: false,
      error: "audioSourceMode must be 'tts' or 'custom_upload'.",
    };
  }

  const customTextEn =
    typeof body.customTextEn === "string" ? body.customTextEn.trim() : "";
  const customTextVi =
    typeof body.customTextVi === "string" ? body.customTextVi.trim() : "";

  const rawAssetIdEn =
    body.audioAssetIdEn === undefined ||
    body.audioAssetIdEn === null ||
    body.audioAssetIdEn === ""
      ? null
      : typeof body.audioAssetIdEn === "string"
        ? body.audioAssetIdEn.trim()
        : "__invalid__";

  if (
    rawAssetIdEn === "__invalid__" ||
    (rawAssetIdEn !== null && !UUID_REGEX.test(rawAssetIdEn))
  ) {
    return { ok: false, error: "audioAssetIdEn must be a valid UUID or null." };
  }

  const rawAssetIdVi =
    body.audioAssetIdVi === undefined ||
    body.audioAssetIdVi === null ||
    body.audioAssetIdVi === ""
      ? null
      : typeof body.audioAssetIdVi === "string"
        ? body.audioAssetIdVi.trim()
        : "__invalid__";

  if (
    rawAssetIdVi === "__invalid__" ||
    (rawAssetIdVi !== null && !UUID_REGEX.test(rawAssetIdVi))
  ) {
    return { ok: false, error: "audioAssetIdVi must be a valid UUID or null." };
  }

  return {
    ok: true,
    fields: {
      targetType: targetType as NarrationTargetType,
      levelOrModeKey: rawKey,
      enabled: body.enabled,
      audioSourceMode: audioSourceMode as NarrationAudioSourceMode,
      customTextEn,
      customTextVi,
      audioAssetIdEn: rawAssetIdEn,
      audioAssetIdVi: rawAssetIdVi,
    },
  };
}

const PACKAGE_CONFIG_SELECT = `
  id, package_id, target_type, level_or_mode_key, enabled, audio_source_mode,
  custom_text_en, custom_text_vi,
  audio_asset_id_en, text_sha256_en,
  audio_asset_id_vi, text_sha256_vi,
  updated_at,
  asset_en:test_audio_assets!audio_asset_id_en(public_url, text_sha256),
  asset_vi:test_audio_assets!audio_asset_id_vi(public_url, text_sha256)
`;

const SESSION_OVERRIDE_SELECT = `
  id, session_id, target_type, level_or_mode_key, enabled, audio_source_mode,
  custom_text_en, custom_text_vi,
  audio_asset_id_en, text_sha256_en,
  audio_asset_id_vi, text_sha256_vi,
  updated_at,
  asset_en:test_audio_assets!audio_asset_id_en(public_url, text_sha256),
  asset_vi:test_audio_assets!audio_asset_id_vi(public_url, text_sha256)
`;

async function fetchSinglePackageConfig(
  admin: SupabaseClient,
  id: string,
): Promise<RawPackageConfigRow | null> {
  const { data } = await admin
    .from("test_package_narration_configs")
    .select(PACKAGE_CONFIG_SELECT)
    .eq("id", id)
    .maybeSingle<RawPackageConfigRow>();
  return data ?? null;
}

async function fetchSingleSessionOverride(
  admin: SupabaseClient,
  id: string,
): Promise<RawSessionOverrideRow | null> {
  const { data } = await admin
    .from("test_session_narration_overrides")
    .select(SESSION_OVERRIDE_SELECT)
    .eq("id", id)
    .maybeSingle<RawSessionOverrideRow>();
  return data ?? null;
}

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
      { ok: false, error: "Server configuration is missing." },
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

  if (action === "listPackageConfigs") {
    const packageId =
      typeof body.packageId === "string" && body.packageId.trim()
        ? body.packageId.trim()
        : null;

    if (packageId !== null && !UUID_REGEX.test(packageId)) {
      return jsonResponse({ ok: false, error: "Invalid packageId." }, 400);
    }

    let query = admin
      .from("test_package_narration_configs")
      .select(PACKAGE_CONFIG_SELECT)
      .order("target_type", { ascending: true })
      .order("level_or_mode_key", { ascending: true, nullsFirst: true });

    if (packageId) {
      query = query.eq("package_id", packageId);
    }

    const { data, error } = await query;
    if (error) {
      return jsonResponse(
        { ok: false, error: error.message ?? "Failed to list package configs." },
        500,
      );
    }

    const configs = ((data ?? []) as RawPackageConfigRow[]).map(mapPackageConfig);
    return jsonResponse({ ok: true, configs });
  }

  if (action === "upsertPackageConfig") {
    const packageId =
      typeof body.packageId === "string" ? body.packageId.trim() : "";
    if (!UUID_REGEX.test(packageId)) {
      return jsonResponse(
        { ok: false, error: "Valid packageId is required." },
        400,
      );
    }

    const parsed = parseNarrationFields(body);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, 400);
    }
    const f = parsed.fields;

    const { data: pkg, error: pkgError } = await admin
      .from("test_packages")
      .select("id")
      .eq("id", packageId)
      .maybeSingle();

    if (pkgError || !pkg) {
      return jsonResponse({ ok: false, error: "Test package not found." }, 404);
    }

    const [textSha256En, textSha256Vi] = await Promise.all([
      computeSha256Hex(f.customTextEn),
      computeSha256Hex(f.customTextVi),
    ]);

    const payload = {
      package_id: packageId,
      target_type: f.targetType,
      level_or_mode_key: f.levelOrModeKey,
      enabled: f.enabled,
      audio_source_mode: f.audioSourceMode,
      custom_text_en: f.customTextEn || null,
      custom_text_vi: f.customTextVi || null,
      audio_asset_id_en: f.audioAssetIdEn,
      text_sha256_en: textSha256En,
      audio_asset_id_vi: f.audioAssetIdVi,
      text_sha256_vi: textSha256Vi,
      updated_by: caller.id,
    };

    let existingQuery = admin
      .from("test_package_narration_configs")
      .select("id")
      .eq("package_id", packageId)
      .eq("target_type", f.targetType);

    existingQuery =
      f.levelOrModeKey === null
        ? existingQuery.is("level_or_mode_key", null)
        : existingQuery.eq("level_or_mode_key", f.levelOrModeKey);

    const { data: existingRow } = await existingQuery.maybeSingle<{ id: string }>();

    let savedId: string | null = null;
    if (existingRow) {
      const { data: updated, error: updateError } = await admin
        .from("test_package_narration_configs")
        .update(payload)
        .eq("id", existingRow.id)
        .select("id")
        .single<{ id: string }>();

      if (updateError || !updated) {
        return jsonResponse(
          {
            ok: false,
            error: updateError?.message ?? "Failed to update package narration config.",
          },
          400,
        );
      }
      savedId = updated.id;
    } else {
      const { data: inserted, error: insertError } = await admin
        .from("test_package_narration_configs")
        .insert(payload)
        .select("id")
        .single<{ id: string }>();

      if (insertError?.code === "23505") {
        let retryQuery = admin
          .from("test_package_narration_configs")
          .select("id")
          .eq("package_id", packageId)
          .eq("target_type", f.targetType);
        retryQuery =
          f.levelOrModeKey === null
            ? retryQuery.is("level_or_mode_key", null)
            : retryQuery.eq("level_or_mode_key", f.levelOrModeKey);
        const { data: raced } = await retryQuery.maybeSingle<{ id: string }>();
        if (raced) {
          const { data: updated, error: retryUpdateErr } = await admin
            .from("test_package_narration_configs")
            .update(payload)
            .eq("id", raced.id)
            .select("id")
            .single<{ id: string }>();
          if (retryUpdateErr || !updated) {
            return jsonResponse(
              {
                ok: false,
                error:
                  retryUpdateErr?.message ??
                  "Failed to update package narration config.",
              },
              400,
            );
          }
          savedId = updated.id;
        }
      } else if (insertError || !inserted) {
        return jsonResponse(
          {
            ok: false,
            error:
              insertError?.message ?? "Failed to save package narration config.",
          },
          400,
        );
      } else {
        savedId = inserted.id;
      }
    }

    if (!savedId) {
      return jsonResponse(
        { ok: false, error: "Failed to persist package narration config." },
        500,
      );
    }

    const fullRow = await fetchSinglePackageConfig(admin, savedId);
    if (!fullRow) {
      return jsonResponse(
        { ok: false, error: "Saved config could not be loaded." },
        500,
      );
    }

    return jsonResponse({ ok: true, config: mapPackageConfig(fullRow) });
  }

  if (action === "listSessionOverrides") {
    const sessionId =
      typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    if (!UUID_REGEX.test(sessionId)) {
      return jsonResponse(
        { ok: false, error: "Valid sessionId is required." },
        400,
      );
    }

    const { data, error } = await admin
      .from("test_session_narration_overrides")
      .select(SESSION_OVERRIDE_SELECT)
      .eq("session_id", sessionId)
      .order("target_type", { ascending: true })
      .order("level_or_mode_key", { ascending: true, nullsFirst: true });

    if (error) {
      return jsonResponse(
        {
          ok: false,
          error: error.message ?? "Failed to list session overrides.",
        },
        500,
      );
    }

    const overrides = ((data ?? []) as RawSessionOverrideRow[]).map(
      mapSessionOverride,
    );
    return jsonResponse({ ok: true, overrides });
  }

  if (action === "upsertSessionOverride") {
    const sessionId =
      typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    if (!UUID_REGEX.test(sessionId)) {
      return jsonResponse(
        { ok: false, error: "Valid sessionId is required." },
        400,
      );
    }

    const parsed = parseNarrationFields(body);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, 400);
    }
    const f = parsed.fields;

    const { data: sessionRow, error: sessionErr } = await admin
      .from("scoring_sessions")
      .select("id")
      .eq("id", sessionId)
      .maybeSingle();

    if (sessionErr || !sessionRow) {
      return jsonResponse(
        { ok: false, error: "Target scoring session not found." },
        404,
      );
    }

    const [textSha256En, textSha256Vi] = await Promise.all([
      computeSha256Hex(f.customTextEn),
      computeSha256Hex(f.customTextVi),
    ]);

    const payload = {
      session_id: sessionId,
      target_type: f.targetType,
      level_or_mode_key: f.levelOrModeKey,
      enabled: f.enabled,
      audio_source_mode: f.audioSourceMode,
      custom_text_en: f.customTextEn || null,
      custom_text_vi: f.customTextVi || null,
      audio_asset_id_en: f.audioAssetIdEn,
      text_sha256_en: textSha256En,
      audio_asset_id_vi: f.audioAssetIdVi,
      text_sha256_vi: textSha256Vi,
      updated_by: caller.id,
    };

    let existingQuery = admin
      .from("test_session_narration_overrides")
      .select("id")
      .eq("session_id", sessionId)
      .eq("target_type", f.targetType);

    existingQuery =
      f.levelOrModeKey === null
        ? existingQuery.is("level_or_mode_key", null)
        : existingQuery.eq("level_or_mode_key", f.levelOrModeKey);

    const { data: existingRow } = await existingQuery.maybeSingle<{ id: string }>();

    let savedId: string | null = null;
    if (existingRow) {
      const { data: updated, error: updateError } = await admin
        .from("test_session_narration_overrides")
        .update(payload)
        .eq("id", existingRow.id)
        .select("id")
        .single<{ id: string }>();

      if (updateError || !updated) {
        return jsonResponse(
          {
            ok: false,
            error:
              updateError?.message ?? "Failed to update session override.",
          },
          400,
        );
      }
      savedId = updated.id;
    } else {
      const { data: inserted, error: insertError } = await admin
        .from("test_session_narration_overrides")
        .insert(payload)
        .select("id")
        .single<{ id: string }>();

      if (insertError?.code === "23505") {
        let retryQuery = admin
          .from("test_session_narration_overrides")
          .select("id")
          .eq("session_id", sessionId)
          .eq("target_type", f.targetType);
        retryQuery =
          f.levelOrModeKey === null
            ? retryQuery.is("level_or_mode_key", null)
            : retryQuery.eq("level_or_mode_key", f.levelOrModeKey);
        const { data: raced } = await retryQuery.maybeSingle<{ id: string }>();
        if (raced) {
          const { data: updated, error: retryUpdateErr } = await admin
            .from("test_session_narration_overrides")
            .update(payload)
            .eq("id", raced.id)
            .select("id")
            .single<{ id: string }>();
          if (retryUpdateErr || !updated) {
            return jsonResponse(
              {
                ok: false,
                error:
                  retryUpdateErr?.message ??
                  "Failed to update session override.",
              },
              400,
            );
          }
          savedId = updated.id;
        }
      } else if (insertError || !inserted) {
        return jsonResponse(
          {
            ok: false,
            error: insertError?.message ?? "Failed to save session override.",
          },
          400,
        );
      } else {
        savedId = inserted.id;
      }
    }

    if (!savedId) {
      return jsonResponse(
        { ok: false, error: "Failed to persist session override." },
        500,
      );
    }

    const fullRow = await fetchSingleSessionOverride(admin, savedId);
    if (!fullRow) {
      return jsonResponse(
        { ok: false, error: "Saved override could not be loaded." },
        500,
      );
    }

    return jsonResponse({ ok: true, override: mapSessionOverride(fullRow) });
  }

  if (action === "uploadCustomAudio") {
    const rawMime = typeof body.mimeType === "string" ? body.mimeType : "";
    const normalizedMime = rawMime.split(";")[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Unsupported audio MIME type. Allowed: mp3/mpeg, wav, ogg, webm, mp4/m4a, aac.",
        },
        400,
      );
    }

    const language = body.language;
    if (language !== "en" && language !== "vi" && language !== "bilingual") {
      return jsonResponse(
        { ok: false, error: "language must be 'en', 'vi', or 'bilingual'." },
        400,
      );
    }

    const base64Data =
      typeof body.base64Data === "string" ? body.base64Data : "";
    const decoded = decodeBase64Audio(base64Data);
    if ("error" in decoded) {
      return jsonResponse({ ok: false, error: decoded.error }, decoded.status);
    }

    const safeFileName = sanitizeIdentifier(body.fileName, "custom-audio.mp3");
    const safeAssetKey = sanitizeIdentifier(
      body.assetKey,
      `custom_${language}_${Date.now()}`,
    );
    const storagePath = `custom/${safeAssetKey}/${Date.now()}-${safeFileName}`;

    const { error: uploadError } = await admin.storage
      .from("test-audio")
      .upload(storagePath, decoded.bytes, {
        contentType: normalizedMime,
        upsert: true,
      });

    if (uploadError) {
      return jsonResponse(
        { ok: false, error: uploadError.message ?? "Storage upload failed." },
        500,
      );
    }

    const { data: urlData } = admin.storage
      .from("test-audio")
      .getPublicUrl(storagePath);

    const { data: assetRow, error: assetError } = await admin
      .from("test_audio_assets")
      .upsert(
        {
          asset_key: safeAssetKey,
          storage_bucket: "test-audio",
          storage_path: storagePath,
          public_url: urlData.publicUrl,
          language,
          source_mode: "custom_upload",
          text_sha256: null,
          byte_size: decoded.bytes.byteLength,
          created_by: caller.id,
        },
        { onConflict: "asset_key" },
      )
      .select(
        "id, asset_key, storage_bucket, storage_path, public_url, language, source_mode, byte_size, created_at",
      )
      .single();

    if (assetError || !assetRow) {
      return jsonResponse(
        {
          ok: false,
          error: assetError?.message ?? "Failed to record uploaded audio asset.",
        },
        500,
      );
    }

    return jsonResponse({
      ok: true,
      asset: {
        id: assetRow.id,
        assetKey: assetRow.asset_key,
        storageBucket: assetRow.storage_bucket,
        storagePath: assetRow.storage_path,
        publicUrl: assetRow.public_url,
        language: assetRow.language,
        sourceMode: assetRow.source_mode,
        byteSize: assetRow.byte_size,
        createdAt: assetRow.created_at,
      },
    });
  }

  return jsonResponse({ ok: false, error: "Unsupported action." }, 400);
});
