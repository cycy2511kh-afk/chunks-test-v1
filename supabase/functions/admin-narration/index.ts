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
const DEFAULT_TTS_MODEL = "gemini-3.8-flash-tts";
const DEFAULT_TTS_VOICE_EN = "Iapetus";
const DEFAULT_TTS_VOICE_VI = "Callirrhoe";
const POS_PREFIX_REGEX =
  /^(?:noun|verb|adjective|adverb|danh từ|động từ|tính từ|trạng từ)\s*:\s*/i;

interface RedHintInput {
  slot?: number;
  category?: string;
  detail?: string;
  text?: string;
  translation?: string;
  placement?: string;
}

function stripPosPrefix(text: string): string {
  return text.replace(POS_PREFIX_REGEX, "").trim();
}

function isGeminiTtsModel(model: string): boolean {
  return model.trim().toLowerCase().startsWith("gemini-");
}

function escapeSsmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function normalizeRedHintsForUpdate(rawHints: unknown[]): Array<{
  slot: 1 | 2 | 3 | 4;
  category: string;
  detail?: string;
  text: string;
  translation?: string;
  placement?: string;
}> {
  const result: Array<{
    slot: 1 | 2 | 3 | 4;
    category: string;
    detail?: string;
    text: string;
    translation?: string;
    placement?: string;
  }> = [];

  for (const entry of rawHints.slice(0, 4)) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const rawSlot = Number(obj.slot);
    const slot = (
      rawSlot >= 1 && rawSlot <= 4 ? Math.trunc(rawSlot) : result.length + 1
    ) as 1 | 2 | 3 | 4;
    const rawText = typeof obj.text === "string" ? obj.text.trim() : "";
    const text = slot === 2 ? stripPosPrefix(rawText) : rawText;
    if (!text) continue;
    const detail = typeof obj.detail === "string" ? obj.detail.trim() : "";
    const translation =
      typeof obj.translation === "string" ? obj.translation.trim() : "";
    const placement =
      typeof obj.placement === "string" ? obj.placement.trim() : "";
    result.push({
      slot,
      category:
        typeof obj.category === "string" && obj.category.trim()
          ? obj.category.trim()
          : "Chunks",
      ...(detail ? { detail } : {}),
      text,
      ...(translation ? { translation } : {}),
      ...(placement ? { placement } : {}),
    });
  }

  return result.sort((a, b) => a.slot - b.slot);
}

function buildRedHintsGeminiPrompt(hints: RedHintInput[]): string {
  const ordered = [...hints]
    .sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0))
    .map((h) => stripPosPrefix(String(h.text ?? "").trim()))
    .filter(Boolean);
  if (ordered.length === 0) return "";
  return ordered.length >= 2 ? ordered.join(" <short pause> ") : ordered[0];
}

function buildRedHintsSsml(hints: RedHintInput[]): string {
  const ordered = [...hints]
    .sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0))
    .map((h) => stripPosPrefix(String(h.text ?? "").trim()))
    .filter(Boolean);
  if (ordered.length === 0) return "<speak></speak>";
  const body =
    ordered.length >= 2
      ? ordered.map(escapeSsmlText).join(' <break time="1000ms"/> ')
      : escapeSsmlText(ordered[0]);
  return `<speak>${body}</speak>`;
}

function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hasRiffWaveHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

function parseSampleRateFromMimeType(mimeType: string): number {
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

function wrapPcm16AsWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);

  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 36 + dataSize, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  out.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt 
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36); // data
  view.setUint32(40, dataSize, true);
  out.set(pcmBytes, 44);
  return out;
}

interface TestItemJoinRow {
  id: string;
  package_id: string;
  set_id: string;
  module_key: string;
  item_uid: string;
  mode: number;
  level: number;
  order_in_level: number;
  cvr_ohm: number;
  cci_a: number;
  prompt_language: string;
  prompt_text_for_tts: string;
  sentence_en: string | null;
  sentence_vi: string | null;
  hint_count: number | null;
  hints_json: unknown;
  pause_between_hints_sec: number | null;
  source_green_item_uid: string | null;
  audio_asset_id: string | null;
  audio_asset?:
    | { public_url?: string | null }
    | Array<{ public_url?: string | null }>
    | null;
}

function mapTestItemResponse(row: TestItemJoinRow) {
  const joinedAsset = Array.isArray(row.audio_asset)
    ? row.audio_asset[0]
    : row.audio_asset;
  const audioUrl = joinedAsset?.public_url ?? undefined;
  return {
    id: row.id,
    packageId: row.package_id,
    setId: row.set_id,
    moduleKey: row.module_key,
    itemUid: row.item_uid,
    mode: Number(row.mode),
    level: Number(row.level),
    orderInLevel: Number(row.order_in_level),
    cvrOhm: Number(row.cvr_ohm),
    cciA: Number(row.cci_a),
    promptLanguage: row.prompt_language,
    promptTextForTts: row.prompt_text_for_tts,
    ...(row.sentence_en ? { sentenceEn: row.sentence_en } : {}),
    ...(row.sentence_vi ? { sentenceVi: row.sentence_vi } : {}),
    ...(row.hint_count ? { hintCount: row.hint_count } : {}),
    ...(Array.isArray(row.hints_json) ? { hints: row.hints_json } : {}),
    pauseBetweenHintsSec: Number(row.pause_between_hints_sec ?? 0),
    ...(row.source_green_item_uid
      ? { sourceGreenItemUid: row.source_green_item_uid }
      : {}),
    ...(row.audio_asset_id ? { audioAssetId: row.audio_asset_id } : {}),
    ...(audioUrl ? { audioUrl } : {}),
  };
}

async function linkAudioAssetToTestItem(
  admin: SupabaseClient,
  testItemId: string,
  assetId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const { data: itemRow, error: itemErr } = await admin
    .from("test_items")
    .select("id, set_id, module_key, item_uid")
    .eq("id", testItemId)
    .maybeSingle<{
      id: string;
      set_id: string;
      module_key: string;
      item_uid: string;
    }>();

  if (itemErr || !itemRow) {
    return { ok: false, error: "Target test item not found.", status: 404 };
  }

  const { error: updateErr } = await admin
    .from("test_items")
    .update({ audio_asset_id: assetId })
    .eq("id", itemRow.id);

  if (updateErr) {
    return {
      ok: false,
      error: updateErr.message ?? "Failed to link audio asset to test item.",
      status: 500,
    };
  }

  if (itemRow.module_key === "green_test") {
    await admin
      .from("test_items")
      .update({ audio_asset_id: assetId })
      .eq("set_id", itemRow.set_id)
      .eq("module_key", "blue_test")
      .eq("source_green_item_uid", itemRow.item_uid);
  }

  return { ok: true };
}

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

    const rawTestItemId =
      body.testItemId === undefined ||
      body.testItemId === null ||
      body.testItemId === ""
        ? null
        : typeof body.testItemId === "string"
          ? body.testItemId.trim()
          : "__invalid__";

    if (
      rawTestItemId === "__invalid__" ||
      (rawTestItemId !== null && !UUID_REGEX.test(rawTestItemId))
    ) {
      return jsonResponse(
        { ok: false, error: "testItemId must be a valid UUID." },
        400,
      );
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

    if (rawTestItemId) {
      const linkResult = await linkAudioAssetToTestItem(
        admin,
        rawTestItemId,
        assetRow.id,
      );
      if ("error" in linkResult) {
        return jsonResponse(
          { ok: false, error: linkResult.error },
          linkResult.status,
        );
      }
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

  if (action === "generateTtsAudio") {
    const language = body.language;
    if (language !== "en" && language !== "vi") {
      return jsonResponse(
        { ok: false, error: "language must be 'en' or 'vi'." },
        400,
      );
    }

    const rawTestItemId =
      body.testItemId === undefined ||
      body.testItemId === null ||
      body.testItemId === ""
        ? null
        : typeof body.testItemId === "string"
          ? body.testItemId.trim()
          : "__invalid__";

    if (
      rawTestItemId === "__invalid__" ||
      (rawTestItemId !== null && !UUID_REGEX.test(rawTestItemId))
    ) {
      return jsonResponse(
        { ok: false, error: "testItemId must be a valid UUID." },
        400,
      );
    }

    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const isRedHints = body.isRedHints === true;
    const rawHints = Array.isArray(body.hints)
      ? (body.hints as RedHintInput[])
      : [];

    const model =
      typeof body.model === "string" && body.model.trim()
        ? body.model.trim()
        : (getEnv("TTS_MODEL") ?? DEFAULT_TTS_MODEL);
    const voice =
      typeof body.voice === "string" && body.voice.trim()
        ? body.voice.trim()
        : language === "vi"
          ? (getEnv("TTS_VOICE_VI") ?? DEFAULT_TTS_VOICE_VI)
          : (getEnv("TTS_VOICE_EN") ?? DEFAULT_TTS_VOICE_EN);

    const geminiModel = isGeminiTtsModel(model);
    let synthesizedPrompt = rawText;
    let isSsml = false;

    if (isRedHints && rawHints.length > 0) {
      if (geminiModel) {
        synthesizedPrompt = buildRedHintsGeminiPrompt(rawHints);
        isSsml = false;
      } else {
        synthesizedPrompt = buildRedHintsSsml(rawHints);
        isSsml = true;
      }
    }

    if (!synthesizedPrompt) {
      return jsonResponse(
        { ok: false, error: "Non-empty text or hints are required for TTS." },
        400,
      );
    }

    let audioBytes: Uint8Array;
    let contentType: string;
    let ext: string;

    if (geminiModel) {
      const apiKey = getEnv("GEMINI_API_KEY") ?? getEnv("GOOGLE_TTS_API_KEY");
      if (!apiKey) {
        return jsonResponse(
          {
            ok: false,
            error:
              "Server TTS API key (GEMINI_API_KEY or GOOGLE_TTS_API_KEY) is not configured.",
          },
          503,
        );
      }

      if (model.toLowerCase().startsWith("gemini-3.8-")) {
        const ttsRes = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/interactions",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              model,
              input: [
                {
                  type: "user_input",
                  content: [{ type: "text", text: synthesizedPrompt }],
                },
              ],
              response_format: { type: "audio" },
              generation_config: {
                speech_config: [{ voice }],
              },
            }),
          },
        );
        if (!ttsRes.ok) {
          const errText = await ttsRes.text();
          return jsonResponse(
            {
              ok: false,
              error: `Gemini Interactions TTS failed (${ttsRes.status}): ${errText}`,
            },
            502,
          );
        }
        const interaction = (await ttsRes.json()) as {
          output_audio?: { data?: string; mime_type?: string };
        };
        const audioData = interaction?.output_audio?.data;
        const mimeType = interaction?.output_audio?.mime_type ?? "audio/wav";
        if (!audioData) {
          return jsonResponse(
            {
              ok: false,
              error: `Gemini Interactions TTS missing output_audio.data for ${model}.`,
            },
            502,
          );
        }
        const raw = base64ToBytes(audioData);
        audioBytes = hasRiffWaveHeader(raw)
          ? raw
          : wrapPcm16AsWav(raw, parseSampleRateFromMimeType(mimeType));
        contentType = "audio/wav";
        ext = "wav";
      } else {
        const ttsRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: synthesizedPrompt }] }],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voice },
                  },
                },
              },
            }),
          },
        );
        if (!ttsRes.ok) {
          const errText = await ttsRes.text();
          return jsonResponse(
            {
              ok: false,
              error: `Gemini generateContent TTS failed (${ttsRes.status}): ${errText}`,
            },
            502,
          );
        }
        const json = (await ttsRes.json()) as {
          data?: string;
          candidates?: Array<{
            content?: {
              parts?: Array<{
                inlineData?: { data?: string; mimeType?: string };
              }>;
            };
          }>;
        };
        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        const inlineData = parts.find((p) => p?.inlineData?.data)?.inlineData;
        const base64Data = inlineData?.data ?? json?.data;
        const mimeType =
          inlineData?.mimeType ?? "audio/L16;codec=pcm;rate=24000";
        if (!base64Data) {
          return jsonResponse(
            {
              ok: false,
              error: `Gemini generateContent TTS missing audio data for ${model}.`,
            },
            502,
          );
        }
        const raw = base64ToBytes(base64Data);
        audioBytes = hasRiffWaveHeader(raw)
          ? raw
          : wrapPcm16AsWav(raw, parseSampleRateFromMimeType(mimeType));
        contentType = "audio/wav";
        ext = "wav";
      }
    } else {
      const cloudKey = getEnv("GOOGLE_TTS_API_KEY");
      if (!cloudKey) {
        return jsonResponse(
          {
            ok: false,
            error:
              "Server TTS API key (GEMINI_API_KEY or GOOGLE_TTS_API_KEY) is not configured.",
          },
          503,
        );
      }

      const voiceConfig =
        language === "vi"
          ? { languageCode: "vi-VN", name: "vi-VN-Neural2-A" }
          : { languageCode: "en-US", name: "en-US-Neural2-F" };

      const ttsRes = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(cloudKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: isSsml
              ? { ssml: synthesizedPrompt }
              : { text: synthesizedPrompt },
            voice: voiceConfig,
            audioConfig: { audioEncoding: "MP3" },
          }),
        },
      );
      if (!ttsRes.ok) {
        const errText = await ttsRes.text();
        return jsonResponse(
          {
            ok: false,
            error: `Google Cloud TTS failed (${ttsRes.status}): ${errText}`,
          },
          502,
        );
      }
      const json = (await ttsRes.json()) as { audioContent?: string };
      if (!json?.audioContent) {
        return jsonResponse(
          { ok: false, error: "Google Cloud TTS returned empty audioContent." },
          502,
        );
      }
      audioBytes = base64ToBytes(json.audioContent);
      contentType = "audio/mpeg";
      ext = "mp3";
    }

    const safeAssetKey = sanitizeIdentifier(
      body.assetKey,
      `tts_${language}_${Date.now()}`,
    );
    const storagePath = rawTestItemId
      ? `items/tts/${safeAssetKey}/${Date.now()}.${ext}`
      : `tts/${safeAssetKey}/${Date.now()}.${ext}`;

    const textSha256 = rawTestItemId
      ? await computeSha256Hex(`${model}:${voice}:${synthesizedPrompt}`)
      : await computeSha256Hex(rawText || synthesizedPrompt);

    const { error: uploadError } = await admin.storage
      .from("test-audio")
      .upload(storagePath, audioBytes, {
        contentType,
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
          source_mode: "tts",
          text_sha256: textSha256,
          byte_size: audioBytes.byteLength,
          tts_model: model,
          tts_voice: voice,
          created_by: caller.id,
        },
        { onConflict: "asset_key" },
      )
      .select(
        "id, asset_key, storage_bucket, storage_path, public_url, language, source_mode, text_sha256, tts_model, tts_voice",
      )
      .single();

    if (assetError || !assetRow) {
      return jsonResponse(
        {
          ok: false,
          error: assetError?.message ?? "Failed to record TTS audio asset.",
        },
        500,
      );
    }

    if (rawTestItemId) {
      const linkResult = await linkAudioAssetToTestItem(
        admin,
        rawTestItemId,
        assetRow.id,
      );
      if ("error" in linkResult) {
        return jsonResponse(
          { ok: false, error: linkResult.error },
          linkResult.status,
        );
      }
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
        sourceMode: "tts",
        textSha256: assetRow.text_sha256,
        ttsModel: assetRow.tts_model,
        ttsVoice: assetRow.tts_voice,
      },
    });
  }

  if (action === "updateTestItem") {
    const itemId = typeof body.itemId === "string" ? body.itemId.trim() : "";
    if (!UUID_REGEX.test(itemId)) {
      return jsonResponse(
        { ok: false, error: "Valid itemId UUID is required." },
        400,
      );
    }

    const { data: existing, error: fetchErr } = await admin
      .from("test_items")
      .select(
        "id, package_id, set_id, module_key, item_uid, mode, level, order_in_level, cvr_ohm, cci_a, prompt_language, prompt_text_for_tts, sentence_en, sentence_vi, hint_count, hints_json, pause_between_hints_sec, source_green_item_uid, audio_asset_id",
      )
      .eq("id", itemId)
      .maybeSingle<TestItemJoinRow>();

    if (fetchErr || !existing) {
      return jsonResponse({ ok: false, error: "Test item not found." }, 404);
    }

    const updates: Record<string, unknown> = {};

    if (typeof body.sentenceEn === "string") {
      updates.sentence_en = body.sentenceEn.trim() || null;
    }
    if (typeof body.sentenceVi === "string") {
      updates.sentence_vi = body.sentenceVi.trim() || null;
    }
    if (typeof body.promptTextForTts === "string") {
      const trimmedPrompt = body.promptTextForTts.trim();
      if (!trimmedPrompt) {
        return jsonResponse(
          { ok: false, error: "promptTextForTts cannot be empty." },
          400,
        );
      }
      updates.prompt_text_for_tts = trimmedPrompt;
    }

    if ("audioAssetId" in body) {
      const rawAudioId = body.audioAssetId;
      if (rawAudioId === null || rawAudioId === "") {
        updates.audio_asset_id = null;
      } else if (
        typeof rawAudioId === "string" &&
        UUID_REGEX.test(rawAudioId.trim())
      ) {
        updates.audio_asset_id = rawAudioId.trim();
      } else {
        return jsonResponse(
          { ok: false, error: "audioAssetId must be a valid UUID or null." },
          400,
        );
      }
    }

    if (existing.module_key === "red_test" && Array.isArray(body.hints)) {
      const normalizedHints = normalizeRedHintsForUpdate(body.hints);
      if (normalizedHints.length === 0) {
        return jsonResponse(
          { ok: false, error: "Red test items require at least one hint." },
          400,
        );
      }
      const pauseSec = normalizedHints.length >= 2 ? 1.0 : 0.0;
      const joinedPrompt = normalizedHints
        .map((h) => h.text)
        .join(pauseSec > 0 ? " [PAUSE 1.0s] " : " ");
      updates.hints_json = normalizedHints;
      updates.hint_count = normalizedHints.length;
      updates.pause_between_hints_sec = pauseSec;
      updates.prompt_text_for_tts = joinedPrompt;
    } else if (
      existing.module_key !== "red_test" &&
      typeof body.promptTextForTts !== "string" &&
      (typeof body.sentenceEn === "string" ||
        typeof body.sentenceVi === "string")
    ) {
      const nextEn =
        typeof body.sentenceEn === "string"
          ? body.sentenceEn.trim()
          : (existing.sentence_en ?? "");
      const nextVi =
        typeof body.sentenceVi === "string"
          ? body.sentenceVi.trim()
          : (existing.sentence_vi ?? "");
      const derivedPrompt =
        existing.prompt_language === "vi"
          ? nextVi || nextEn
          : nextEn || nextVi;
      if (derivedPrompt) {
        updates.prompt_text_for_tts = derivedPrompt;
      }
    }

    if (Object.keys(updates).length === 0) {
      return jsonResponse(
        { ok: false, error: "No valid fields provided to update." },
        400,
      );
    }

    const { data: updatedRow, error: updateErr } = await admin
      .from("test_items")
      .update(updates)
      .eq("id", existing.id)
      .select(
        "id, package_id, set_id, module_key, item_uid, mode, level, order_in_level, cvr_ohm, cci_a, prompt_language, prompt_text_for_tts, sentence_en, sentence_vi, hint_count, hints_json, pause_between_hints_sec, source_green_item_uid, audio_asset_id, audio_asset:test_audio_assets(public_url)",
      )
      .single<TestItemJoinRow>();

    if (updateErr || !updatedRow) {
      return jsonResponse(
        {
          ok: false,
          error: updateErr?.message ?? "Failed to update test item.",
        },
        400,
      );
    }

    if (existing.module_key === "green_test") {
      const blueUpdates: Record<string, unknown> = {};
      if ("sentence_en" in updates) {
        blueUpdates.sentence_en = updates.sentence_en;
      }
      if ("sentence_vi" in updates) {
        blueUpdates.sentence_vi = updates.sentence_vi;
      }
      if ("prompt_text_for_tts" in updates) {
        blueUpdates.prompt_text_for_tts = updates.prompt_text_for_tts;
      }
      if ("audio_asset_id" in updates) {
        blueUpdates.audio_asset_id = updates.audio_asset_id;
      }
      if (Object.keys(blueUpdates).length > 0) {
        await admin
          .from("test_items")
          .update(blueUpdates)
          .eq("set_id", existing.set_id)
          .eq("module_key", "blue_test")
          .eq("source_green_item_uid", existing.item_uid);
      }
    }

    return jsonResponse({
      ok: true,
      item: mapTestItemResponse(updatedRow),
    });
  }

  return jsonResponse({ ok: false, error: "Unsupported action." }, 400);
});
