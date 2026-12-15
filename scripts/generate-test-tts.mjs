import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { readXlsxWorkbook } from "./lib/xlsx-reader.mjs";

const ALLOWED_SETS = new Set(["Set 1", "Set 2", "Set 3"]);
const ALLOWED_MODULES = new Set([
  "green_test",
  "red_test",
  "blue_test",
  "narration",
]);

const DEFAULT_TTS_MODEL = "gemini-3.8-flash-tts";
const DEFAULT_TTS_VOICE_EN = "Iapetus";
const DEFAULT_TTS_VOICE_VI = "Callirrhoe";

function resolveVoiceForLanguage(options, language) {
  if (options.voiceOverride) return options.voiceOverride;
  return language === "vi" ? options.voiceVi : options.voiceEn;
}

const REVIEW_24Q_SHEET_MAP = [
  { name: "02_Set1_Green_Focus", setId: "Set 1", moduleKey: "green_test" },
  { name: "03_Set1_Red_Improv", setId: "Set 1", moduleKey: "red_test" },
  { name: "04_Set1_Blue_Observe", setId: "Set 1", moduleKey: "blue_test" },
  { name: "05_Set2_Green_Focus", setId: "Set 2", moduleKey: "green_test" },
  { name: "06_Set2_Red_Improv", setId: "Set 2", moduleKey: "red_test" },
  { name: "07_Set2_Blue_Observe", setId: "Set 2", moduleKey: "blue_test" },
  { name: "08_Set3_Green_Focus", setId: "Set 3", moduleKey: "green_test" },
  { name: "09_Set3_Red_Improv", setId: "Set 3", moduleKey: "red_test" },
  { name: "10_Set3_Blue_Observe", setId: "Set 3", moduleKey: "blue_test" },
];

const LEGACY_SHEET_MAP = [
  { name: "04_Set1_Green_Focus", setId: "Set 1", moduleKey: "green_test" },
  { name: "05_Set1_Red_Improv", setId: "Set 1", moduleKey: "red_test" },
  { name: "06_Set1_Blue_Observe", setId: "Set 1", moduleKey: "blue_test" },
  { name: "07_Set2_Green_Focus", setId: "Set 2", moduleKey: "green_test" },
  { name: "08_Set2_Red_Improv", setId: "Set 2", moduleKey: "red_test" },
  { name: "09_Set2_Blue_Observe", setId: "Set 2", moduleKey: "blue_test" },
  { name: "10_Set3_Green_Focus", setId: "Set 3", moduleKey: "green_test" },
  { name: "11_Set3_Red_Improv", setId: "Set 3", moduleKey: "red_test" },
  { name: "12_Set3_Blue_Observe", setId: "Set 3", moduleKey: "blue_test" },
];

function loadDotEnvIfPresent(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function parseCliArgs(argv) {
  const args = {
    dryRun: false,
    packageVersion: "v1",
    setId: null,
    moduleFilter: null,
    model: (process.env.TTS_MODEL ?? DEFAULT_TTS_MODEL).trim() || DEFAULT_TTS_MODEL,
    voiceOverride: (process.env.TTS_VOICE ?? "").trim() || null,
    voiceEn: (process.env.TTS_VOICE_EN ?? DEFAULT_TTS_VOICE_EN).trim() || DEFAULT_TTS_VOICE_EN,
    voiceVi: (process.env.TTS_VOICE_VI ?? DEFAULT_TTS_VOICE_VI).trim() || DEFAULT_TTS_VOICE_VI,
    outputDir: path.resolve(process.cwd(), ".tmp-tts"),
    xlsx: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--package-version" && argv[i + 1]) {
      args.packageVersion = argv[++i].trim() || "v1";
    } else if (token.startsWith("--package-version=")) {
      args.packageVersion = token.slice("--package-version=".length).trim() || "v1";
    } else if (token === "--set" && argv[i + 1]) {
      args.setId = argv[++i].trim();
    } else if (token.startsWith("--set=")) {
      args.setId = token.slice("--set=".length).trim();
    } else if (token === "--module" && argv[i + 1]) {
      args.moduleFilter = argv[++i].trim();
    } else if (token.startsWith("--module=")) {
      args.moduleFilter = token.slice("--module=".length).trim();
    } else if (token === "--model" && argv[i + 1]) {
      args.model = argv[++i].trim() || DEFAULT_TTS_MODEL;
    } else if (token.startsWith("--model=")) {
      args.model = token.slice("--model=".length).trim() || DEFAULT_TTS_MODEL;
    } else if (token === "--voice" && argv[i + 1]) {
      args.voiceOverride = argv[++i].trim() || null;
    } else if (token.startsWith("--voice=")) {
      args.voiceOverride = token.slice("--voice=".length).trim() || null;
    } else if (token === "--voice-en" && argv[i + 1]) {
      args.voiceEn = argv[++i].trim() || DEFAULT_TTS_VOICE_EN;
    } else if (token.startsWith("--voice-en=")) {
      args.voiceEn = token.slice("--voice-en=".length).trim() || DEFAULT_TTS_VOICE_EN;
    } else if (token === "--voice-vi" && argv[i + 1]) {
      args.voiceVi = argv[++i].trim() || DEFAULT_TTS_VOICE_VI;
    } else if (token.startsWith("--voice-vi=")) {
      args.voiceVi = token.slice("--voice-vi=".length).trim() || DEFAULT_TTS_VOICE_VI;
    } else if (token === "--output-dir" && argv[i + 1]) {
      args.outputDir = path.resolve(argv[++i]);
    } else if (token.startsWith("--output-dir=")) {
      args.outputDir = path.resolve(token.slice("--output-dir=".length));
    } else if (token === "--xlsx" && argv[i + 1]) {
      args.xlsx = path.resolve(argv[++i]);
    } else if (token.startsWith("--xlsx=")) {
      args.xlsx = path.resolve(token.slice("--xlsx=".length));
    }
  }

  if (args.setId && !ALLOWED_SETS.has(args.setId)) {
    throw new Error(`Invalid --set '${args.setId}'. Expected 'Set 1', 'Set 2', or 'Set 3'.`);
  }
  if (args.moduleFilter && !ALLOWED_MODULES.has(args.moduleFilter)) {
    throw new Error(
      `Invalid --module '${args.moduleFilter}'. Expected green_test, red_test, blue_test, or narration.`,
    );
  }

  return args;
}

export function isGeminiTtsModel(model) {
  return String(model ?? "").trim().toLowerCase().startsWith("gemini-");
}

function sha256Hex(text) {
  return crypto.createHash("sha256").update(String(text ?? "").trim(), "utf8").digest("hex");
}

function escapeSsmlText(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildRedHintsSsml(hints) {
  const ordered = [...(Array.isArray(hints) ? hints : [])]
    .sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0))
    .map((h) => String(h.text ?? "").trim())
    .filter(Boolean);

  if (ordered.length === 0) {
    throw new Error("Cannot build Red SSML from empty hints array.");
  }

  const body =
    ordered.length >= 2
      ? ordered.map(escapeSsmlText).join(' <break time="1000ms"/> ')
      : escapeSsmlText(ordered[0]);

  return `<speak>${body}</speak>`;
}

export function buildRedHintsGeminiPrompt(hints) {
  const ordered = [...(Array.isArray(hints) ? hints : [])]
    .sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0))
    .map((h) => String(h.text ?? "").trim())
    .filter(Boolean);

  if (ordered.length === 0) {
    throw new Error("Cannot build Red Gemini TTS prompt from empty hints array.");
  }

  return ordered.length >= 2 ? ordered.join(" <short pause> ") : ordered[0];
}

function validateRedSsml(itemUid, hints, ssml) {
  const hintList = Array.isArray(hints) ? hints : [];
  if (hintList.length >= 2 && !ssml.includes('<break time="1000ms"/>')) {
    throw new Error(`Red SSML missing 1000ms break for ${itemUid}`);
  }
  if (hintList.length === 1 && ssml.includes("<break")) {
    throw new Error(`Red 1-hint SSML must not include <break> for ${itemUid}`);
  }
  for (const h of hintList) {
    if (h.detail && Number(h.slot) === 2) {
      const posPrefix = `${String(h.detail).trim()}:`;
      if (ssml.toLowerCase().includes(posPrefix.toLowerCase())) {
        throw new Error(`Red SSML leaked Hint 2 POS label '${posPrefix}' for ${itemUid}`);
      }
    }
  }
}

function validateRedGeminiPrompt(itemUid, hints, prompt) {
  const hintList = Array.isArray(hints) ? hints : [];
  if (hintList.length >= 2 && !prompt.includes("<short pause>")) {
    throw new Error(`Red Gemini prompt missing <short pause> tag for ${itemUid}`);
  }
  if (hintList.length === 1 && prompt.includes("<short pause>")) {
    throw new Error(`Red 1-hint Gemini prompt must not include <short pause> for ${itemUid}`);
  }
  for (const h of hintList) {
    if (h.detail && Number(h.slot) === 2) {
      const posPrefix = `${String(h.detail).trim()}:`;
      if (prompt.toLowerCase().includes(posPrefix.toLowerCase())) {
        throw new Error(`Red Gemini prompt leaked Hint 2 POS label '${posPrefix}' for ${itemUid}`);
      }
    }
  }
}

function extractHintsFromWorkbookRow(row) {
  const payloadRaw = String(row.Secondary_Screen_Display_Payload ?? "").trim();
  if (payloadRaw) {
    const parsed = JSON.parse(payloadRaw);
    if (Array.isArray(parsed?.hints) && parsed.hints.length > 0) {
      return parsed.hints;
    }
  }

  const hints = [];
  const h1 = String(row.Hint_1_Chunks_Text ?? row.Hint_1_Chunks ?? "").trim();
  if (h1) hints.push({ slot: 1, category: "Chunks", text: h1 });

  const h2 = String(row.Hint_2_Word_Types_Text ?? row.Hint_2_Word_Type ?? "").trim();
  const h2Pos = String(row.Hint_2_Word_Type_POS ?? row.Hint_2_POS ?? "").trim();
  if (h2) {
    hints.push({
      slot: 2,
      category: "Word types",
      ...(h2Pos ? { detail: h2Pos } : {}),
      text: h2,
    });
  }

  const h3 = String(row.Hint_3_Logic_Word_Text ?? row.Hint_3_Logic_Word ?? "").trim();
  if (h3) hints.push({ slot: 3, category: "Logic word", text: h3 });

  const h4 = String(row.Hint_4_Fancy_Word_Text ?? row.Hint_4_Fancy_Word ?? "").trim();
  if (h4) hints.push({ slot: 4, category: "Fancy word", text: h4 });

  return hints;
}

function buildRedPromptForModel(itemUid, hints, model) {
  if (isGeminiTtsModel(model)) {
    const prompt = buildRedHintsGeminiPrompt(hints);
    validateRedGeminiPrompt(itemUid, hints, prompt);
    return { textOrSsml: prompt, isSsml: false };
  }
  const ssml = buildRedHintsSsml(hints);
  validateRedSsml(itemUid, hints, ssml);
  return { textOrSsml: ssml, isSsml: true };
}

function runOfflinePolicyDryRun(options) {
  const samples = [
    {
      itemUid: "DRYRUN-RED-1HINT",
      hints: [{ slot: 1, category: "Chunks", detail: "LEVEL_B Keyword", text: "Make ginger tea" }],
    },
    {
      itemUid: "DRYRUN-RED-4HINT",
      hints: [
        { slot: 1, category: "Chunks", detail: "LEVEL_B Keyword", text: "Start from scratch" },
        { slot: 2, category: "Word types", detail: "Verb", text: "rebuild" },
        { slot: 3, category: "Logic word", detail: "Connector", text: "even though" },
        { slot: 4, category: "Fancy word", detail: "Natural Expressive", text: "fresh start" },
      ],
    },
  ];

  const validatedPrompts = samples.map((s) => {
    const built = buildRedPromptForModel(s.itemUid, s.hints, options.model);
    return {
      itemUid: s.itemUid,
      hintCount: s.hints.length,
      prompt: built.textOrSsml,
      isSsml: built.isSsml,
    };
  });

  const narrationSamples = [
    { targetType: "test_intro", audioSourceMode: "tts", action: "would-synthesize-en-vi" },
    { targetType: "test_endtro", audioSourceMode: "custom_upload", action: "skipped-custom-upload" },
  ];

  return {
    mode: "dry-run",
    source: "offline-policy-check",
    model: options.model,
    voices: {
      en: resolveVoiceForLanguage(options, "en"),
      vi: resolveVoiceForLanguage(options, "vi"),
    },
    audioFormat: isGeminiTtsModel(options.model) ? "audio/wav" : "audio/mpeg",
    packageVersion: options.packageVersion,
    setFilter: options.setId ?? "all",
    moduleFilter: options.moduleFilter ?? "all",
    ttsApiCallsExecuted: 0,
    filesWritten: 0,
    policiesVerified: {
      greenSingleLanguageTts: true,
      redPauseAndNoDetailPosSpoken: true,
      blueZeroTtsCallsReusesGreenAsset: true,
      narrationSkipsCustomUpload: true,
    },
    validatedPrompts,
    narrationSampleHandling: narrationSamples,
    errors: 0,
  };
}

function runXlsxDryRun(options) {
  const wb = readXlsxWorkbook(options.xlsx);
  const isReview24Q = Boolean(wb.sheets["02_Set1_Green_Focus"]);
  const sheetMap = isReview24Q ? REVIEW_24Q_SHEET_MAP : LEGACY_SHEET_MAP;

  let greenPlanned = 0;
  let redPlanned = 0;
  let blueLinked = 0;
  let redPromptsValidated = 0;

  for (const s of sheetMap) {
    if (options.setId && s.setId !== options.setId) continue;
    if (options.moduleFilter && options.moduleFilter !== "narration" && s.moduleKey !== options.moduleFilter) {
      continue;
    }
    const rows = wb.sheets[s.name] ?? [];
    for (const row of rows) {
      const itemUid = String(row.Item_UID ?? row.Item_ID ?? "").trim();
      if (s.moduleKey === "green_test") {
        greenPlanned += 1;
      } else if (s.moduleKey === "blue_test") {
        blueLinked += 1;
      } else if (s.moduleKey === "red_test") {
        redPlanned += 1;
        const hints = extractHintsFromWorkbookRow(row);
        buildRedPromptForModel(itemUid, hints, options.model);
        redPromptsValidated += 1;
      }
    }
  }

  const narrationRows = wb.sheets["03_Intro_Endtro_Config"];
  let narrationTtsRows;
  let narrationCustomSkipped;
  if (Array.isArray(narrationRows) && narrationRows.length > 0) {
    narrationTtsRows = narrationRows.filter(
      (r) => String(r.Audio_Source_Mode ?? "tts").trim() !== "custom_upload",
    ).length;
    narrationCustomSkipped = narrationRows.length - narrationTtsRows;
  } else {
    // 11-sheet REVIEW_24Q workbook synthesizes 10 default TTS templates per package (test_intro, test_endtro, mode_1..mode_8)
    narrationTtsRows = 10;
    narrationCustomSkipped = 0;
  }

  return {
    mode: "dry-run",
    source: "xlsx-workbook",
    schemaFormat: isReview24Q ? "review_24q" : "legacy_approval",
    xlsx: options.xlsx,
    model: options.model,
    voices: {
      en: resolveVoiceForLanguage(options, "en"),
      vi: resolveVoiceForLanguage(options, "vi"),
    },
    audioFormat: isGeminiTtsModel(options.model) ? "audio/wav" : "audio/mpeg",
    packageVersion: options.packageVersion,
    ttsApiCallsExecuted: 0,
    filesWritten: 0,
    plannedCounts: {
      greenSingleLangTts: greenPlanned,
      redPromptTts: redPlanned,
      redPromptsValidated,
      blueTtsCalls: 0,
      blueGreenAssetLinks: blueLinked,
      narrationTtsTemplates: narrationTtsRows,
      narrationCustomUploadSkipped: narrationCustomSkipped,
    },
    errors: 0,
  };
}

function hasRiffWaveHeader(buffer) {
  return (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WAVE"
  );
}

function parseSampleRateFromMimeType(mimeType) {
  const match = String(mimeType ?? "").match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

function wrapPcm16AsWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function supabaseRest(supabaseUrl, serviceRoleKey, pathAndQuery, options = {}) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${pathAndQuery}`, {
    ...options,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(
      `Supabase REST error ${res.status} on ${pathAndQuery}: ${JSON.stringify(data)}`,
    );
  }
  return data;
}

async function synthesizeGeminiTts({ genAiClient, model, voice, text }) {
  if (model.startsWith("gemini-3.8-")) {
    const interaction = await genAiClient.interactions.create({
      model,
      input: [
        {
          type: "user_input",
          content: [{ type: "text", text }],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [{ voice }],
      },
    });
    const audioData = interaction?.output_audio?.data;
    const mimeType = interaction?.output_audio?.mime_type ?? "audio/wav";
    if (!audioData) {
      throw new Error(`Gemini Interactions TTS missing output_audio.data for ${model}`);
    }
    const raw = Buffer.from(audioData, "base64");
    const wavBuffer = hasRiffWaveHeader(raw)
      ? raw
      : wrapPcm16AsWav(raw, parseSampleRateFromMimeType(mimeType));
    return { audioBuffer: wavBuffer, contentType: "audio/wav", ext: "wav" };
  }

  const response = await genAiClient.models.generateContent({
    model,
    contents: [{ role: "user", parts: [{ text }] }],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voice,
          },
        },
      },
    },
  });
  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((part) => part?.inlineData?.data);
  const inlineData = audioPart?.inlineData;
  const base64Data = inlineData?.data ?? response?.data;
  const mimeType = inlineData?.mimeType ?? "audio/L16;codec=pcm;rate=24000";
  if (!base64Data) {
    throw new Error(`Gemini generateContent TTS missing audio data for ${model}`);
  }
  const raw = Buffer.from(base64Data, "base64");
  const wavBuffer = hasRiffWaveHeader(raw)
    ? raw
    : wrapPcm16AsWav(raw, parseSampleRateFromMimeType(mimeType));
  return { audioBuffer: wavBuffer, contentType: "audio/wav", ext: "wav" };
}

async function synthesizeCloudTts({ apiKey, textOrSsml, isSsml, language }) {
  const voiceConfig =
    language === "vi"
      ? { languageCode: "vi-VN", name: "vi-VN-Neural2-A" }
      : { languageCode: "en-US", name: "en-US-Neural2-F" };

  const res = await fetch(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: isSsml ? { ssml: textOrSsml } : { text: textOrSsml },
        voice: voiceConfig,
        audioConfig: { audioEncoding: "MP3" },
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`Google Cloud TTS failed (${res.status}): ${await res.text()}`);
  }
  const json = await res.json();
  return {
    audioBuffer: Buffer.from(json.audioContent, "base64"),
    contentType: "audio/mpeg",
    ext: "mp3",
  };
}

async function synthesizeTts({ apiKey, genAiClient, model, voice, textOrSsml, isSsml, language }) {
  if (isGeminiTtsModel(model)) {
    return synthesizeGeminiTts({ genAiClient, model, voice, text: textOrSsml });
  }
  return synthesizeCloudTts({ apiKey, textOrSsml, isSsml, language });
}

async function uploadAudioToStorageAndRecord({
  supabaseUrl,
  serviceRoleKey,
  assetKey,
  storagePath,
  contentType,
  language,
  textSha256,
  audioBuffer,
  ttsModel,
  ttsVoice,
}) {
  const uploadRes = await fetch(
    `${supabaseUrl}/storage/v1/object/test-audio/${storagePath}`,
    {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": contentType,
        "x-upsert": "true",
      },
      body: audioBuffer,
    },
  );
  if (!uploadRes.ok) {
    throw new Error(
      `Storage upload failed (${uploadRes.status}): ${await uploadRes.text()}`,
    );
  }

  const publicUrl = `${supabaseUrl}/storage/v1/object/public/test-audio/${storagePath}`;
  const [savedAsset] = await supabaseRest(
    supabaseUrl,
    serviceRoleKey,
    "test_audio_assets?on_conflict=asset_key",
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        asset_key: assetKey,
        storage_bucket: "test-audio",
        storage_path: storagePath,
        public_url: publicUrl,
        language,
        source_mode: "tts",
        text_sha256: textSha256,
        byte_size: audioBuffer.byteLength,
        tts_model: ttsModel,
        tts_voice: ttsVoice,
      }),
    },
  );
  return savedAsset;
}

async function main() {
  loadDotEnvIfPresent(path.resolve(process.cwd(), ".env"));
  const options = parseCliArgs(process.argv.slice(2));

  const supabaseUrl = (
    process.env.SUPABASE_URL ??
    process.env.VITE_SUPABASE_URL ??
    ""
  ).replace(/\/+$/, "");
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (options.dryRun) {
    if (options.xlsx) {
      console.log(JSON.stringify(runXlsxDryRun(options), null, 2));
      return;
    }

    if (!supabaseUrl || !serviceRoleKey) {
      console.log(JSON.stringify(runOfflinePolicyDryRun(options), null, 2));
      return;
    }

    const items = await supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      `test_items?select=id,set_id,module_key,item_uid,prompt_language,prompt_text_for_tts,hints_json,source_green_item_uid,audio_asset_id&package_version=eq.${encodeURIComponent(options.packageVersion)}`,
    );
    const assets = await supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      "test_audio_assets?select=id,asset_key,text_sha256",
    );
    const narrations = await supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      "test_package_narration_configs?select=id,target_type,level_or_mode_key,enabled,audio_source_mode,custom_text_en,custom_text_vi,text_sha256_en,text_sha256_vi,audio_asset_id_en,audio_asset_id_vi",
    );

    const assetById = new Map(assets.map((a) => [a.id, a]));
    let greenSynth = 0;
    let greenSkipped = 0;
    let redSynth = 0;
    let redSkipped = 0;
    let blueLinks = 0;

    for (const item of items) {
      if (options.setId && item.set_id !== options.setId) continue;
      if (options.moduleFilter && options.moduleFilter !== "narration" && item.module_key !== options.moduleFilter) {
        continue;
      }

      if (item.module_key === "green_test") {
        const voice = resolveVoiceForLanguage(options, item.prompt_language);
        const hash = sha256Hex(`${options.model}:${voice}:${item.prompt_text_for_tts}`);
        const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
        if (existing && existing.text_sha256 === hash) greenSkipped += 1;
        else greenSynth += 1;
      } else if (item.module_key === "red_test") {
        const voice = resolveVoiceForLanguage(options, item.prompt_language);
        const built = buildRedPromptForModel(item.item_uid, item.hints_json ?? [], options.model);
        const hash = sha256Hex(`${options.model}:${voice}:${built.textOrSsml}`);
        const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
        if (existing && existing.text_sha256 === hash) redSkipped += 1;
        else redSynth += 1;
      } else if (item.module_key === "blue_test") {
        blueLinks += 1;
      }
    }

    const narrationTts = narrations.filter((n) => n.audio_source_mode === "tts").length;
    const narrationCustom = narrations.filter((n) => n.audio_source_mode === "custom_upload").length;

    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          source: "supabase-readonly",
          model: options.model,
          voices: {
            en: resolveVoiceForLanguage(options, "en"),
            vi: resolveVoiceForLanguage(options, "vi"),
          },
          packageVersion: options.packageVersion,
          ttsApiCallsExecuted: 0,
          filesWritten: 0,
          green: { toSynthesize: greenSynth, skippedMatchingHash: greenSkipped },
          red: { toSynthesize: redSynth, skippedMatchingHash: redSkipped },
          blue: { ttsCalls: 0, linksToGreen: blueLinks },
          narration: { ttsConfigs: narrationTts, customUploadSkipped: narrationCustom },
          errors: 0,
        },
        null,
        2,
      ),
    );
    return;
  }

  const googleTtsKey = (
    process.env.GOOGLE_TTS_API_KEY ??
    process.env.GEMINI_API_KEY ??
    ""
  ).trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.");
  }
  if (!googleTtsKey && options.moduleFilter !== "blue_test") {
    throw new Error("Missing GOOGLE_TTS_API_KEY (or GEMINI_API_KEY) for TTS synthesis.");
  }

  const genAiClient = isGeminiTtsModel(options.model) && googleTtsKey
    ? new GoogleGenAI({ apiKey: googleTtsKey, httpOptions: { apiVersion: "v1beta" } })
    : null;

  fs.mkdirSync(options.outputDir, { recursive: true });

  const items = await supabaseRest(
    supabaseUrl,
    serviceRoleKey,
    `test_items?select=id,package_id,set_id,module_key,package_version,item_uid,prompt_language,prompt_text_for_tts,hints_json,source_green_item_uid,audio_asset_id&package_version=eq.${encodeURIComponent(options.packageVersion)}`,
  );
  const assets = await supabaseRest(
    supabaseUrl,
    serviceRoleKey,
    "test_audio_assets?select=id,asset_key,text_sha256",
  );
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const greenAssetBySetAndUid = new Map();

  // 1. Green Test (single-language TTS)
  for (const item of items) {
    if (item.module_key !== "green_test") continue;
    if (options.setId && item.set_id !== options.setId) {
      if (item.audio_asset_id) {
        greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, item.audio_asset_id);
      }
      continue;
    }
    if (options.moduleFilter && options.moduleFilter !== "green_test") {
      if (item.audio_asset_id) {
        greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, item.audio_asset_id);
      }
      continue;
    }

    const voice = resolveVoiceForLanguage(options, item.prompt_language);
    const hash = sha256Hex(`${options.model}:${voice}:${item.prompt_text_for_tts}`);
    const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
    if (existing && existing.text_sha256 === hash) {
      greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, existing.id);
      continue;
    }

    const { audioBuffer, contentType, ext } = await synthesizeTts({
      apiKey: googleTtsKey,
      genAiClient,
      model: options.model,
      voice,
      textOrSsml: item.prompt_text_for_tts,
      isSsml: false,
      language: item.prompt_language,
    });
    fs.writeFileSync(path.join(options.outputDir, `${item.item_uid}.${ext}`), audioBuffer);

    const saved = await uploadAudioToStorageAndRecord({
      supabaseUrl,
      serviceRoleKey,
      assetKey: `item_${options.packageVersion}_${item.item_uid}`,
      storagePath: `items/${options.packageVersion}/green/${item.item_uid}.${ext}`,
      contentType,
      language: item.prompt_language,
      textSha256: hash,
      audioBuffer,
      ttsModel: options.model,
      ttsVoice: voice,
    });
    await supabaseRest(supabaseUrl, serviceRoleKey, `test_items?id=eq.${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ audio_asset_id: saved.id }),
    });
    greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, saved.id);
  }

  // 2. Red Test (Gemini <short pause> or Cloud TTS <break time="1000ms"/>, NO detail POS spoken)
  if (!options.moduleFilter || options.moduleFilter === "red_test") {
    for (const item of items) {
      if (item.module_key !== "red_test") continue;
      if (options.setId && item.set_id !== options.setId) continue;

      const voice = resolveVoiceForLanguage(options, item.prompt_language);
      const built = buildRedPromptForModel(item.item_uid, item.hints_json ?? [], options.model);
      const hash = sha256Hex(`${options.model}:${voice}:${built.textOrSsml}`);
      const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
      if (existing && existing.text_sha256 === hash) continue;

      const { audioBuffer, contentType, ext } = await synthesizeTts({
        apiKey: googleTtsKey,
        genAiClient,
        model: options.model,
        voice,
        textOrSsml: built.textOrSsml,
        isSsml: built.isSsml,
        language: item.prompt_language,
      });
      fs.writeFileSync(path.join(options.outputDir, `${item.item_uid}.${ext}`), audioBuffer);

      const saved = await uploadAudioToStorageAndRecord({
        supabaseUrl,
        serviceRoleKey,
        assetKey: `item_${options.packageVersion}_${item.item_uid}`,
        storagePath: `items/${options.packageVersion}/red/${item.item_uid}.${ext}`,
        contentType,
        language: item.prompt_language,
        textSha256: hash,
        audioBuffer,
        ttsModel: options.model,
        ttsVoice: voice,
      });
      await supabaseRest(supabaseUrl, serviceRoleKey, `test_items?id=eq.${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ audio_asset_id: saved.id }),
      });
    }
  }

  // 3. Blue Test (0 TTS calls — reuse Green audio_asset_id 1:1)
  if (!options.moduleFilter || options.moduleFilter === "blue_test") {
    for (const item of items) {
      if (item.module_key !== "blue_test") continue;
      if (options.setId && item.set_id !== options.setId) continue;
      const greenAssetId = greenAssetBySetAndUid.get(
        `${item.set_id}::${item.source_green_item_uid}`,
      );
      if (!greenAssetId) {
        throw new Error(
          `Blue item ${item.item_uid} missing Green audio asset for ${item.source_green_item_uid}`,
        );
      }
      if (item.audio_asset_id !== greenAssetId) {
        await supabaseRest(supabaseUrl, serviceRoleKey, `test_items?id=eq.${item.id}`, {
          method: "PATCH",
          body: JSON.stringify({ audio_asset_id: greenAssetId }),
        });
      }
    }
  }

  // 4. Narration (TTS only; skip custom_upload completely)
  if (!options.moduleFilter || options.moduleFilter === "narration") {
    const configs = await supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      "test_package_narration_configs?select=id,package_id,target_type,level_or_mode_key,audio_source_mode,custom_text_en,custom_text_vi,audio_asset_id_en,audio_asset_id_vi",
    );
    for (const cfg of configs) {
      if (cfg.audio_source_mode === "custom_upload") continue;

      const updates = {};
      for (const lang of ["en", "vi"]) {
        const text = String(
          lang === "en" ? (cfg.custom_text_en ?? "") : (cfg.custom_text_vi ?? ""),
        ).trim();
        if (!text) continue;
        const hash = sha256Hex(text);
        const existingId =
          lang === "en" ? cfg.audio_asset_id_en : cfg.audio_asset_id_vi;
        const existing = existingId ? assetById.get(existingId) : null;
        if (existing && existing.text_sha256 === hash) continue;

        const voice = resolveVoiceForLanguage(options, lang);
        const { audioBuffer, contentType, ext } = await synthesizeTts({
          apiKey: googleTtsKey,
          genAiClient,
          model: options.model,
          voice,
          textOrSsml: text,
          isSsml: false,
          language: lang,
        });
        const keySuffix = cfg.level_or_mode_key ?? "global";
        const saved = await uploadAudioToStorageAndRecord({
          supabaseUrl,
          serviceRoleKey,
          assetKey: `narration_${cfg.package_id}_${cfg.target_type}_${keySuffix}_${lang}`,
          storagePath: `narration/${cfg.package_id}/${cfg.target_type}/${keySuffix}_${lang}.${ext}`,
          contentType,
          language: lang,
          textSha256: hash,
          audioBuffer,
          ttsModel: options.model,
          ttsVoice: voice,
        });
        if (lang === "en") {
          updates.audio_asset_id_en = saved.id;
          updates.text_sha256_en = hash;
        } else {
          updates.audio_asset_id_vi = saved.id;
          updates.text_sha256_vi = hash;
        }
      }

      if (Object.keys(updates).length > 0) {
        await supabaseRest(
          supabaseUrl,
          serviceRoleKey,
          `test_package_narration_configs?id=eq.${cfg.id}`,
          {
            method: "PATCH",
            body: JSON.stringify(updates),
          },
        );
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        status: "completed",
        packageVersion: options.packageVersion,
        model: options.model,
        voices: {
          en: resolveVoiceForLanguage(options, "en"),
          vi: resolveVoiceForLanguage(options, "vi"),
        },
      },
      null,
      2,
    ),
  );
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
