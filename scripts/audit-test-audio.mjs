import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--package-version" && argv[i + 1]) {
      args.packageVersion = argv[++i].trim() || "v1";
    } else if (token.startsWith("--package-version=")) {
      args.packageVersion = token.slice("--package-version=".length).trim() || "v1";
    }
  }
  return args;
}

export function isNarrationLanguageStale(config, lang, assetRow) {
  // custom_upload is NEVER flagged STALE even if text changed or asset has no text_sha256
  if (config.audio_source_mode === "custom_upload") {
    return false;
  }
  const text = String(
    lang === "en" ? (config.custom_text_en ?? "") : (config.custom_text_vi ?? ""),
  ).trim();
  if (!text) return false;

  const textHash =
    lang === "en" ? config.text_sha256_en : config.text_sha256_vi;
  const assetHash = assetRow?.text_sha256 ?? null;
  if (!assetHash || !textHash) return true;
  return textHash !== assetHash;
}

export function evaluateAuditRules({ packages, items, assets, narrationConfigs }) {
  const errors = [];
  const activePackageIds = new Set(
    packages.filter((p) => p.is_active).map((p) => p.id),
  );
  const assetById = new Map(assets.map((a) => [a.id, a]));

  const activeItems = items.filter((i) => activePackageIds.has(i.package_id));
  const greenBySetUid = new Map();
  for (const item of activeItems) {
    if (item.module_key === "green_test") {
      greenBySetUid.set(`${item.set_id}::${item.item_uid}`, item);
    }
  }

  const urlsToVerify = new Set();

  for (const item of activeItems) {
    if (!item.audio_asset_id) {
      errors.push(`Item ${item.item_uid} (${item.set_id}) has null audio_asset_id.`);
    } else {
      const asset = assetById.get(item.audio_asset_id);
      if (!asset || !asset.public_url) {
        errors.push(`Item ${item.item_uid} references missing audio asset ${item.audio_asset_id}.`);
      } else {
        urlsToVerify.add(asset.public_url);
      }
    }

    if (item.module_key === "blue_test") {
      const green = greenBySetUid.get(`${item.set_id}::${item.source_green_item_uid}`);
      if (!green) {
        errors.push(
          `Blue item ${item.item_uid} missing Green source ${item.source_green_item_uid} in ${item.set_id}.`,
        );
      } else if (item.audio_asset_id !== green.audio_asset_id) {
        errors.push(
          `Blue item ${item.item_uid} audio_asset_id (${item.audio_asset_id}) != Green ${green.item_uid} (${green.audio_asset_id}).`,
        );
      }
    }
  }

  let staleTtsCount = 0;
  let customUploadCount = 0;
  const enabledNarrations = narrationConfigs.filter(
    (c) => activePackageIds.has(c.package_id) && c.enabled,
  );

  for (const cfg of enabledNarrations) {
    if (cfg.audio_source_mode === "custom_upload") {
      customUploadCount += 1;
    }

    for (const lang of ["en", "vi"]) {
      const text = String(
        lang === "en" ? (cfg.custom_text_en ?? "") : (cfg.custom_text_vi ?? ""),
      ).trim();
      const assetId = lang === "en" ? cfg.audio_asset_id_en : cfg.audio_asset_id_vi;
      const asset = assetId ? assetById.get(assetId) : null;

      if (text || assetId) {
        if (!asset || !asset.public_url) {
          errors.push(
            `Enabled narration ${cfg.target_type} (${cfg.level_or_mode_key ?? "global"}, ${lang}) missing audio asset.`,
          );
        } else {
          urlsToVerify.add(asset.public_url);
        }
      }

      if (isNarrationLanguageStale(cfg, lang, asset)) {
        staleTtsCount += 1;
        errors.push(
          `Stale TTS narration ${cfg.target_type} (${cfg.level_or_mode_key ?? "global"}, ${lang}).`,
        );
      }
    }
  }

  return {
    activePackages: activePackageIds.size,
    activeItems: activeItems.length,
    enabledNarrations: enabledNarrations.length,
    customUploadNarrations: customUploadCount,
    staleTtsCount,
    uniqueAudioUrls: [...urlsToVerify],
    errors,
  };
}

async function supabaseRest(supabaseUrl, serviceRoleKey, pathAndQuery) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${pathAndQuery}`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`Supabase REST error ${res.status} on ${pathAndQuery}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function verifyAudioUrlHttp200(url) {
  const res = await fetch(url, { method: "GET" });
  if (res.status !== 200) {
    return { ok: false, status: res.status, bytes: 0 };
  }
  const buf = await res.arrayBuffer();
  return { ok: buf.byteLength > 0, status: res.status, bytes: buf.byteLength };
}

function runOfflineAuditDryRun(options) {
  const sampleEval = evaluateAuditRules({
    packages: [
      { id: "pkg-g", set_id: "Set 1", module_key: "green_test", is_active: true },
      { id: "pkg-b", set_id: "Set 1", module_key: "blue_test", is_active: true },
    ],
    items: [
      {
        id: "i-g1",
        package_id: "pkg-g",
        set_id: "Set 1",
        module_key: "green_test",
        item_uid: "S1-GRN-L01-001",
        audio_asset_id: "asset-1",
      },
      {
        id: "i-b1",
        package_id: "pkg-b",
        set_id: "Set 1",
        module_key: "blue_test",
        item_uid: "S1-BLU-L01-001",
        source_green_item_uid: "S1-GRN-L01-001",
        audio_asset_id: "asset-1",
      },
    ],
    assets: [
      {
        id: "asset-1",
        public_url: "https://example.supabase.co/storage/v1/object/public/test-audio/sample.mp3",
        text_sha256: "abc123",
      },
      {
        id: "asset-custom",
        public_url: "https://example.supabase.co/storage/v1/object/public/test-audio/custom.mp3",
        text_sha256: null,
      },
    ],
    narrationConfigs: [
      {
        package_id: "pkg-g",
        target_type: "test_intro",
        level_or_mode_key: null,
        enabled: true,
        audio_source_mode: "tts",
        custom_text_en: "Welcome",
        custom_text_vi: "Chào mừng",
        text_sha256_en: "abc123",
        text_sha256_vi: "abc123",
        audio_asset_id_en: "asset-1",
        audio_asset_id_vi: "asset-1",
      },
      {
        package_id: "pkg-g",
        target_type: "test_endtro",
        level_or_mode_key: null,
        enabled: true,
        audio_source_mode: "custom_upload",
        custom_text_en: "Edited text without re-TTS",
        custom_text_vi: "Nội dung đã sửa",
        text_sha256_en: "different-hash",
        text_sha256_vi: "different-hash",
        audio_asset_id_en: "asset-custom",
        audio_asset_id_vi: "asset-custom",
      },
    ],
  });

  if (sampleEval.errors.length > 0 || sampleEval.staleTtsCount !== 0) {
    throw new Error(`Offline audit rule self-check failed: ${JSON.stringify(sampleEval)}`);
  }

  return {
    mode: "dry-run",
    source: "offline-rule-verification",
    packageVersion: options.packageVersion,
    checksConfigured: [
      "100% active test_items have non-null audio_asset_id with HTTP 200 & bytes > 0",
      "100% active blue_test items match source_green_item_uid audio_asset_id in same set_id",
      "100% enabled test_package_narration_configs have HTTP 200 language audio",
      "0 tts rows STALE; custom_upload rows NEVER flagged STALE",
    ],
    selfCheckResult: {
      activePackages: sampleEval.activePackages,
      activeItems: sampleEval.activeItems,
      enabledNarrations: sampleEval.enabledNarrations,
      customUploadNarrations: sampleEval.customUploadNarrations,
      staleTtsCount: sampleEval.staleTtsCount,
      errors: sampleEval.errors.length,
    },
    httpProbesExecuted: 0,
    errors: 0,
  };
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

  if (options.dryRun && (!supabaseUrl || !serviceRoleKey)) {
    console.log(JSON.stringify(runOfflineAuditDryRun(options), null, 2));
    return;
  }

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.");
  }

  const [packages, items, assets, narrationConfigs] = await Promise.all([
    supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      `test_packages?select=id,set_id,module_key,package_version,is_active&package_version=eq.${encodeURIComponent(options.packageVersion)}`,
    ),
    supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      `test_items?select=id,package_id,set_id,module_key,item_uid,source_green_item_uid,audio_asset_id&package_version=eq.${encodeURIComponent(options.packageVersion)}`,
    ),
    supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      "test_audio_assets?select=id,public_url,text_sha256,tts_model,tts_voice",
    ).catch((err) => {
      if (String(err?.message ?? "").includes("42703") || String(err?.message ?? "").includes("tts_model")) {
        return supabaseRest(
          supabaseUrl,
          serviceRoleKey,
          "test_audio_assets?select=id,public_url,text_sha256",
        );
      }
      throw err;
    }),
    supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      "test_package_narration_configs?select=id,package_id,target_type,level_or_mode_key,enabled,audio_source_mode,custom_text_en,custom_text_vi,text_sha256_en,text_sha256_vi,audio_asset_id_en,audio_asset_id_vi",
    ),
  ]);

  const result = evaluateAuditRules({ packages, items, assets, narrationConfigs });

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          source: "supabase-readonly",
          packageVersion: options.packageVersion,
          activePackages: result.activePackages,
          activeItems: result.activeItems,
          enabledNarrations: result.enabledNarrations,
          customUploadNarrations: result.customUploadNarrations,
          staleTtsCount: result.staleTtsCount,
          urlsQueuedForHttp200Check: result.uniqueAudioUrls.length,
          httpProbesExecuted: 0,
          errors: result.errors.length,
          errorDetails: result.errors,
        },
        null,
        2,
      ),
    );
    return;
  }

  const httpFailures = [];
  for (const url of result.uniqueAudioUrls) {
    const check = await verifyAudioUrlHttp200(url);
    if (!check.ok) {
      httpFailures.push({ url, status: check.status, bytes: check.bytes });
    }
  }

  const allErrors = [
    ...result.errors,
    ...httpFailures.map((f) => `Audio URL ${f.url} failed HTTP 200 / non-empty check (status=${f.status}, bytes=${f.bytes}).`),
  ];

  console.log(
    JSON.stringify(
      {
        mode: "audit",
        packageVersion: options.packageVersion,
        activePackages: result.activePackages,
        activeItems: result.activeItems,
        enabledNarrations: result.enabledNarrations,
        customUploadNarrations: result.customUploadNarrations,
        staleTtsCount: result.staleTtsCount,
        urlsChecked: result.uniqueAudioUrls.length,
        httpFailures: httpFailures.length,
        errors: allErrors.length,
        errorDetails: allErrors,
      },
      null,
      2,
    ),
  );

  if (allErrors.length > 0) {
    process.exit(1);
  }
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
