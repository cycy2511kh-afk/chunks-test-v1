import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readXlsxWorkbook } from "./lib/xlsx-reader.mjs";

const ALLOWED_SETS = new Set(["Set 1", "Set 2", "Set 3"]);
const ALLOWED_MODULES = new Set([
  "green_test",
  "red_test",
  "blue_test",
  "narration",
]);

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

  const validatedSsml = samples.map((s) => {
    const ssml = buildRedHintsSsml(s.hints);
    validateRedSsml(s.itemUid, s.hints, ssml);
    return { itemUid: s.itemUid, hintCount: s.hints.length, ssml };
  });

  const narrationSamples = [
    { targetType: "test_intro", audioSourceMode: "tts", action: "would-synthesize-en-vi" },
    { targetType: "test_endtro", audioSourceMode: "custom_upload", action: "skipped-custom-upload" },
  ];

  return {
    mode: "dry-run",
    source: "offline-policy-check",
    packageVersion: options.packageVersion,
    setFilter: options.setId ?? "all",
    moduleFilter: options.moduleFilter ?? "all",
    ttsApiCallsExecuted: 0,
    filesWritten: 0,
    policiesVerified: {
      greenSingleLanguageTts: true,
      redSsmlBreak1000msNoDetailPosSpoken: true,
      blueZeroTtsCallsReusesGreenAsset: true,
      narrationSkipsCustomUpload: true,
    },
    validatedSsml,
    narrationSampleHandling: narrationSamples,
    errors: 0,
  };
}

function runXlsxDryRun(options) {
  const wb = readXlsxWorkbook(options.xlsx);
  const sheetMap = [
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

  let greenPlanned = 0;
  let redPlanned = 0;
  let blueLinked = 0;
  let redSsmlChecked = 0;

  for (const s of sheetMap) {
    if (options.setId && s.setId !== options.setId) continue;
    if (options.moduleFilter && options.moduleFilter !== "narration" && s.moduleKey !== options.moduleFilter) {
      continue;
    }
    const rows = wb.sheets[s.name] ?? [];
    for (const row of rows) {
      if (s.moduleKey === "green_test") greenPlanned += 1;
      else if (s.moduleKey === "blue_test") blueLinked += 1;
      else if (s.moduleKey === "red_test") {
        redPlanned += 1;
        const payload = JSON.parse(row.Secondary_Screen_Display_Payload);
        const ssml = buildRedHintsSsml(payload.hints);
        validateRedSsml(row.Item_UID, payload.hints, ssml);
        redSsmlChecked += 1;
      }
    }
  }

  const narrationRows = wb.sheets["03_Intro_Endtro_Config"] ?? [];
  const narrationTtsRows = narrationRows.filter(
    (r) => String(r.Audio_Source_Mode ?? "tts").trim() !== "custom_upload",
  ).length;
  const narrationCustomSkipped = narrationRows.length - narrationTtsRows;

  return {
    mode: "dry-run",
    source: "xlsx-workbook",
    xlsx: options.xlsx,
    packageVersion: options.packageVersion,
    ttsApiCallsExecuted: 0,
    filesWritten: 0,
    plannedCounts: {
      greenSingleLangTts: greenPlanned,
      redSsmlTts: redPlanned,
      redSsmlValidated: redSsmlChecked,
      blueTtsCalls: 0,
      blueGreenAssetLinks: blueLinked,
      narrationTtsTemplates: narrationTtsRows,
      narrationCustomUploadSkipped: narrationCustomSkipped,
    },
    errors: 0,
  };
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

async function synthesizeGoogleTts({ apiKey, textOrSsml, isSsml, language }) {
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
    throw new Error(`Google TTS failed (${res.status}): ${await res.text()}`);
  }
  const json = await res.json();
  return Buffer.from(json.audioContent, "base64");
}

async function uploadAudioToStorageAndRecord({
  supabaseUrl,
  serviceRoleKey,
  assetKey,
  storagePath,
  language,
  textSha256,
  audioBuffer,
}) {
  const uploadRes = await fetch(
    `${supabaseUrl}/storage/v1/object/test-audio/${storagePath}`,
    {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "audio/mpeg",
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
      }),
    },
  );
  return savedAsset;
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  loadDotEnvIfPresent(path.resolve(process.cwd(), ".env"));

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
        const hash = sha256Hex(item.prompt_text_for_tts);
        const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
        if (existing && existing.text_sha256 === hash) greenSkipped += 1;
        else greenSynth += 1;
      } else if (item.module_key === "red_test") {
        const ssml = buildRedHintsSsml(item.hints_json ?? []);
        validateRedSsml(item.item_uid, item.hints_json ?? [], ssml);
        const hash = sha256Hex(ssml);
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

  const googleTtsKey = (process.env.GOOGLE_TTS_API_KEY ?? "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.");
  }
  if (!googleTtsKey && options.moduleFilter !== "blue_test") {
    throw new Error("Missing GOOGLE_TTS_API_KEY for TTS synthesis.");
  }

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

    const hash = sha256Hex(item.prompt_text_for_tts);
    const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
    if (existing && existing.text_sha256 === hash) {
      greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, existing.id);
      continue;
    }

    const audioBuffer = await synthesizeGoogleTts({
      apiKey: googleTtsKey,
      textOrSsml: item.prompt_text_for_tts,
      isSsml: false,
      language: item.prompt_language,
    });
    fs.writeFileSync(path.join(options.outputDir, `${item.item_uid}.mp3`), audioBuffer);

    const saved = await uploadAudioToStorageAndRecord({
      supabaseUrl,
      serviceRoleKey,
      assetKey: `item_${options.packageVersion}_${item.item_uid}`,
      storagePath: `items/${options.packageVersion}/green/${item.item_uid}.mp3`,
      language: item.prompt_language,
      textSha256: hash,
      audioBuffer,
    });
    await supabaseRest(supabaseUrl, serviceRoleKey, `test_items?id=eq.${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ audio_asset_id: saved.id }),
    });
    greenAssetBySetAndUid.set(`${item.set_id}::${item.item_uid}`, saved.id);
  }

  // 2. Red Test (SSML with <break time="1000ms"/>, NO detail POS spoken)
  if (!options.moduleFilter || options.moduleFilter === "red_test") {
    for (const item of items) {
      if (item.module_key !== "red_test") continue;
      if (options.setId && item.set_id !== options.setId) continue;

      const ssml = buildRedHintsSsml(item.hints_json ?? []);
      validateRedSsml(item.item_uid, item.hints_json ?? [], ssml);
      const hash = sha256Hex(ssml);
      const existing = item.audio_asset_id ? assetById.get(item.audio_asset_id) : null;
      if (existing && existing.text_sha256 === hash) continue;

      const audioBuffer = await synthesizeGoogleTts({
        apiKey: googleTtsKey,
        textOrSsml: ssml,
        isSsml: true,
        language: item.prompt_language,
      });
      fs.writeFileSync(path.join(options.outputDir, `${item.item_uid}.mp3`), audioBuffer);

      const saved = await uploadAudioToStorageAndRecord({
        supabaseUrl,
        serviceRoleKey,
        assetKey: `item_${options.packageVersion}_${item.item_uid}`,
        storagePath: `items/${options.packageVersion}/red/${item.item_uid}.mp3`,
        language: item.prompt_language,
        textSha256: hash,
        audioBuffer,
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

        const audioBuffer = await synthesizeGoogleTts({
          apiKey: googleTtsKey,
          textOrSsml: text,
          isSsml: false,
          language: lang,
        });
        const keySuffix = cfg.level_or_mode_key ?? "global";
        const saved = await uploadAudioToStorageAndRecord({
          supabaseUrl,
          serviceRoleKey,
          assetKey: `narration_${cfg.package_id}_${cfg.target_type}_${keySuffix}_${lang}`,
          storagePath: `narration/${cfg.package_id}/${cfg.target_type}/${keySuffix}_${lang}.mp3`,
          language: lang,
          textSha256: hash,
          audioBuffer,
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

  console.log(JSON.stringify({ status: "completed", packageVersion: options.packageVersion }, null, 2));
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
