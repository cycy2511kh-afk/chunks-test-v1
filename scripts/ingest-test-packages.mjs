import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readXlsxWorkbook } from "./lib/xlsx-reader.mjs";

const ITEM_SHEETS = [
  { sheetName: "04_Set1_Green_Focus", setId: "Set 1", moduleKey: "green_test", title: "Set 1 — Green Test (Focus)" },
  { sheetName: "05_Set1_Red_Improv", setId: "Set 1", moduleKey: "red_test", title: "Set 1 — Red Test (Improv)" },
  { sheetName: "06_Set1_Blue_Observe", setId: "Set 1", moduleKey: "blue_test", title: "Set 1 — Blue Test (Observe)" },
  { sheetName: "07_Set2_Green_Focus", setId: "Set 2", moduleKey: "green_test", title: "Set 2 — Green Test (Focus)" },
  { sheetName: "08_Set2_Red_Improv", setId: "Set 2", moduleKey: "red_test", title: "Set 2 — Red Test (Improv)" },
  { sheetName: "09_Set2_Blue_Observe", setId: "Set 2", moduleKey: "blue_test", title: "Set 2 — Blue Test (Observe)" },
  { sheetName: "10_Set3_Green_Focus", setId: "Set 3", moduleKey: "green_test", title: "Set 3 — Green Test (Focus)" },
  { sheetName: "11_Set3_Red_Improv", setId: "Set 3", moduleKey: "red_test", title: "Set 3 — Red Test (Improv)" },
  { sheetName: "12_Set3_Blue_Observe", setId: "Set 3", moduleKey: "blue_test", title: "Set 3 — Blue Test (Observe)" },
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
    xlsx: path.resolve(process.cwd(), "CHUNKS_TEST_PACKAGES_FOR_APPROVAL.xlsx"),
    packageVersion: "v1",
    onlyApproved: true,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--include-unapproved") {
      args.onlyApproved = false;
    } else if (token === "--only-approved") {
      args.onlyApproved = true;
    } else if (token.startsWith("--only-approved=")) {
      args.onlyApproved = token.split("=")[1] !== "false";
    } else if (token === "--xlsx" && argv[i + 1]) {
      args.xlsx = path.resolve(argv[++i]);
    } else if (token.startsWith("--xlsx=")) {
      args.xlsx = path.resolve(token.slice("--xlsx=".length));
    } else if (token === "--package-version" && argv[i + 1]) {
      args.packageVersion = argv[++i].trim() || "v1";
    } else if (token.startsWith("--package-version=")) {
      args.packageVersion = token.slice("--package-version=".length).trim() || "v1";
    }
  }

  return args;
}

function sha256Hex(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return null;
  return crypto.createHash("sha256").update(trimmed, "utf8").digest("hex");
}

function deriveOrderInLevel(itemUid, fallbackOrder) {
  const match = String(itemUid ?? "").trim().match(/-(\d+)$/);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallbackOrder;
}

function parseRedHints(row) {
  const payloadRaw = String(row.Secondary_Screen_Display_Payload ?? "").trim();
  if (payloadRaw) {
    try {
      const parsed = JSON.parse(payloadRaw);
      if (Array.isArray(parsed?.hints) && parsed.hints.length > 0) {
        return parsed.hints.map((h) => ({
          slot: Number(h.slot),
          category: String(h.category ?? ""),
          ...(h.detail ? { detail: String(h.detail) } : {}),
          text: String(h.text ?? ""),
          ...(h.translation ? { translation: String(h.translation) } : {}),
        }));
      }
    } catch {
      // Fall back to structured columns below if payload JSON is malformed.
    }
  }

  const hints = [];
  if (String(row.Hint_1_Chunks_Text ?? "").trim()) {
    hints.push({
      slot: 1,
      category: String(row.Hint_1_Category || "Chunks"),
      text: String(row.Hint_1_Chunks_Text).trim(),
      ...(String(row.Hint_1_Chunks_Translation ?? "").trim()
        ? { translation: String(row.Hint_1_Chunks_Translation).trim() }
        : {}),
    });
  }
  if (String(row.Hint_2_Word_Types_Text ?? "").trim()) {
    hints.push({
      slot: 2,
      category: String(row.Hint_2_Category || "Word types"),
      ...(String(row.Hint_2_Word_Type_POS ?? "").trim()
        ? { detail: String(row.Hint_2_Word_Type_POS).trim() }
        : {}),
      text: String(row.Hint_2_Word_Types_Text).trim(),
      ...(String(row.Hint_2_Word_Types_Translation ?? "").trim()
        ? { translation: String(row.Hint_2_Word_Types_Translation).trim() }
        : {}),
    });
  }
  if (String(row.Hint_3_Logic_Word_Text ?? "").trim()) {
    hints.push({
      slot: 3,
      category: String(row.Hint_3_Category || "Logic word"),
      text: String(row.Hint_3_Logic_Word_Text).trim(),
      ...(String(row.Hint_3_Logic_Word_Translation ?? "").trim()
        ? { translation: String(row.Hint_3_Logic_Word_Translation).trim() }
        : {}),
    });
  }
  if (String(row.Hint_4_Fancy_Word_Text ?? "").trim()) {
    hints.push({
      slot: 4,
      category: String(row.Hint_4_Category || "Fancy word"),
      text: String(row.Hint_4_Fancy_Word_Text).trim(),
      ...(String(row.Hint_4_Fancy_Word_Translation ?? "").trim()
        ? { translation: String(row.Hint_4_Fancy_Word_Translation).trim() }
        : {}),
    });
  }
  return hints;
}

function parseWorkbookData(workbook, options) {
  const errors = [];

  const matrixRows = workbook.sheets["01_24_Levels_Matrix"];
  if (!Array.isArray(matrixRows) || matrixRows.length !== 24) {
    errors.push(
      `01_24_Levels_Matrix expected 24 rows, found ${matrixRows?.length ?? 0}.`,
    );
  }

  const levels24 = (matrixRows ?? []).map((row) => ({
    level: Number.parseInt(row.Level, 10),
    mode: Number.parseInt(row.Mode, 10),
    cvr_ohm: Number.parseInt(row.CVR_Ohm, 10),
    cci_a: Number.parseInt(row.CCI_A, 10),
    language: String(row.Language ?? "").trim(),
    dimension: String(row.Dimension ?? "").trim(),
    hand_flow_name: String(row.Hand_Flow_Name ?? "").trim(),
    flow_type: String(row.Type ?? "").trim(),
    green_target_word_range: String(row.Green_Target_Word_Range ?? "").trim(),
    green_cefr_target: String(row.Green_CEFR_Target ?? "").trim(),
    red_hint_count: Number.parseInt(row.Red_Hint_Count, 10),
    blue_speed_default: Number.parseFloat(row.Blue_Speed_Default || "1.5"),
    blue_speed_max: Number.parseFloat(row.Blue_Speed_Max || "3.0"),
  }));

  // 03_Intro_Endtro_Config has NO Approval_Status column; never apply Approval_Status filter here.
  const narrationSheet = workbook.sheets["03_Intro_Endtro_Config"];
  if (!Array.isArray(narrationSheet) || narrationSheet.length === 0) {
    errors.push("03_Intro_Endtro_Config sheet is missing or empty.");
  }

  const narrationTemplates = (narrationSheet ?? []).map((row) => {
    const targetType = String(row.Target_Type ?? "").trim();
    const rawKey = String(row.Level_Or_Mode_Key ?? "").trim();
    const levelOrModeKey =
      targetType === "test_intro" || targetType === "test_endtro" || rawKey === ""
        ? null
        : rawKey;
    const enabled = String(row.Default_Enabled ?? "1").trim() !== "0";
    const audioSourceMode =
      String(row.Audio_Source_Mode ?? "tts").trim() === "custom_upload"
        ? "custom_upload"
        : "tts";
    const customTextEn = String(row.Script_EN ?? "").trim() || null;
    const customTextVi = String(row.Script_VI ?? "").trim() || null;

    if (!["test_intro", "test_endtro", "session_intro"].includes(targetType)) {
      errors.push(`Invalid Target_Type '${targetType}' in 03_Intro_Endtro_Config.`);
    }

    return {
      target_type: targetType,
      level_or_mode_key: levelOrModeKey,
      enabled,
      audio_source_mode: audioSourceMode,
      custom_text_en: customTextEn,
      custom_text_vi: customTextVi,
      text_sha256_en: sha256Hex(customTextEn),
      text_sha256_vi: sha256Hex(customTextVi),
    };
  });

  const packages = [];
  const sheetSummaries = [];

  for (const sheetMeta of ITEM_SHEETS) {
    const rows = workbook.sheets[sheetMeta.sheetName];
    if (!Array.isArray(rows)) {
      errors.push(`Missing item sheet '${sheetMeta.sheetName}'.`);
      continue;
    }

    packages.push({
      set_id: sheetMeta.setId,
      module_key: sheetMeta.moduleKey,
      package_version: options.packageVersion,
      title: sheetMeta.title,
      is_active: true,
    });

    const perLevelFallbackSeq = new Map();
    let approvedCount = 0;
    let skippedUnapproved = 0;
    const parsedItems = [];

    for (const row of rows) {
      const approvalStatus = String(row.Approval_Status ?? "").trim();
      const level = Number.parseInt(row.Level, 10);
      const nextSeq = (perLevelFallbackSeq.get(level) ?? 0) + 1;
      perLevelFallbackSeq.set(level, nextSeq);

      if (options.onlyApproved && approvalStatus !== "APPROVED") {
        skippedUnapproved += 1;
        continue;
      }
      approvedCount += 1;

      const itemUid = String(row.Item_UID ?? "").trim();
      const mode = Number.parseInt(row.Mode, 10);
      const cvrOhm = Number.parseInt(row.CVR_Ohm, 10);
      const cciA = Number.parseInt(row.CCI_A, 10);
      const promptLanguage = String(row.Prompt_Language ?? "").trim();
      const promptTextForTts = String(row.Prompt_Text_For_TTS ?? "").trim();
      const orderInLevel = deriveOrderInLevel(itemUid, nextSeq);

      if (!itemUid || !Number.isFinite(level) || !promptTextForTts) {
        errors.push(
          `Invalid item row in ${sheetMeta.sheetName}: item_uid='${itemUid}', level='${row.Level}'.`,
        );
        continue;
      }

      const isRed = sheetMeta.moduleKey === "red_test";
      const isBlue = sheetMeta.moduleKey === "blue_test";
      const hintCount = isRed ? Number.parseInt(row.Hint_Count, 10) : null;
      const hintsJson = isRed ? parseRedHints(row) : null;
      const pauseSec = isRed
        ? Number.parseFloat(row.Pause_Between_Hints_Sec || (hintCount >= 2 ? "1.0" : "0.0"))
        : 0.0;

      if (isRed && (!hintsJson || hintsJson.length !== hintCount)) {
        errors.push(
          `Red item ${itemUid} hint_count (${hintCount}) mismatches parsed hints (${hintsJson?.length ?? 0}).`,
        );
      }

      parsedItems.push({
        set_id: sheetMeta.setId,
        module_key: sheetMeta.moduleKey,
        package_version: options.packageVersion,
        item_uid: itemUid,
        mode,
        level,
        order_in_level: orderInLevel,
        cvr_ohm: cvrOhm,
        cci_a: cciA,
        prompt_language: promptLanguage,
        prompt_text_for_tts: promptTextForTts,
        sentence_en: isRed ? null : String(row.Sentence_EN ?? "").trim() || null,
        sentence_vi: isRed ? null : String(row.Sentence_VI ?? "").trim() || null,
        hint_count: hintCount,
        hints_json: hintsJson,
        pause_between_hints_sec: pauseSec,
        source_green_item_uid: isBlue
          ? String(row.Green_Item_UID ?? "").trim() || null
          : null,
        audio_reuse_policy: isBlue
          ? String(row.Audio_Reuse_Policy ?? "REUSE_GREEN_TEST_AUDIO").trim()
          : null,
        approval_status: approvalStatus || "APPROVED",
      });
    }

    sheetSummaries.push({
      sheetName: sheetMeta.sheetName,
      setId: sheetMeta.setId,
      moduleKey: sheetMeta.moduleKey,
      totalRows: rows.length,
      approvedRows: approvedCount,
      skippedUnapproved,
      items: parsedItems,
    });
  }

  return {
    levels24,
    narrationTemplates,
    packages,
    sheetSummaries,
    errors,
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
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    throw new Error(
      `Supabase REST error ${res.status} on ${pathAndQuery}: ${
        typeof data === "string" ? data : JSON.stringify(data)
      }`,
    );
  }
  return data;
}

async function upsertPackageNarrationConfig(supabaseUrl, serviceRoleKey, row) {
  const keyFilter =
    row.level_or_mode_key === null
      ? "level_or_mode_key=is.null"
      : `level_or_mode_key=eq.${encodeURIComponent(row.level_or_mode_key)}`;

  const existing = await supabaseRest(
    supabaseUrl,
    serviceRoleKey,
    `test_package_narration_configs?select=id&package_id=eq.${row.package_id}&target_type=eq.${row.target_type}&${keyFilter}`,
  );

  if (Array.isArray(existing) && existing.length > 0) {
    await supabaseRest(
      supabaseUrl,
      serviceRoleKey,
      `test_package_narration_configs?id=eq.${existing[0].id}`,
      {
        method: "PATCH",
        body: JSON.stringify(row),
      },
    );
  } else {
    await supabaseRest(supabaseUrl, serviceRoleKey, "test_package_narration_configs", {
      method: "POST",
      body: JSON.stringify(row),
    });
  }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (!fs.existsSync(options.xlsx)) {
    throw new Error(`Workbook not found: ${options.xlsx}`);
  }

  const workbook = readXlsxWorkbook(options.xlsx);
  const parsed = parseWorkbookData(workbook, options);

  if (parsed.errors.length > 0) {
    console.error("Workbook validation errors:", parsed.errors);
    process.exit(1);
  }

  const totalWorkbookItems = parsed.sheetSummaries.reduce(
    (sum, s) => sum + s.totalRows,
    0,
  );
  const totalIngestableItems = parsed.sheetSummaries.reduce(
    (sum, s) => sum + s.items.length,
    0,
  );
  const totalNarrationRows =
    parsed.packages.length * parsed.narrationTemplates.length;

  const summary = {
    mode: options.dryRun ? "dry-run" : "apply",
    xlsx: options.xlsx,
    packageVersion: options.packageVersion,
    onlyApproved: options.onlyApproved,
    levels24Count: parsed.levels24.length,
    packagesCount: parsed.packages.length,
    narrationTemplatesPerPackage: parsed.narrationTemplates.length,
    totalPackageNarrationConfigs: totalNarrationRows,
    totalWorkbookItemRows: totalWorkbookItems,
    ingestableItemRows: totalIngestableItems,
    sheets: parsed.sheetSummaries.map((s) => ({
      sheet: s.sheetName,
      setId: s.setId,
      moduleKey: s.moduleKey,
      totalRows: s.totalRows,
      selectedForIngest: s.items.length,
      skippedUnapproved: s.skippedUnapproved,
    })),
    errors: 0,
  };

  if (options.dryRun) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  loadDotEnvIfPresent(path.resolve(process.cwd(), ".env"));
  const supabaseUrl = (
    process.env.SUPABASE_URL ??
    process.env.VITE_SUPABASE_URL ??
    ""
  ).replace(/\/+$/, "");
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  await supabaseRest(supabaseUrl, serviceRoleKey, "test_levels_24?on_conflict=level", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(parsed.levels24),
  });

  const savedPackages = await supabaseRest(
    supabaseUrl,
    serviceRoleKey,
    "test_packages?on_conflict=set_id,module_key,package_version",
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(parsed.packages),
    },
  );

  const packageIdMap = new Map();
  for (const pkg of savedPackages) {
    packageIdMap.set(`${pkg.set_id}::${pkg.module_key}`, pkg.id);
  }

  for (const pkg of savedPackages) {
    for (const tpl of parsed.narrationTemplates) {
      await upsertPackageNarrationConfig(supabaseUrl, serviceRoleKey, {
        package_id: pkg.id,
        ...tpl,
      });
    }
  }

  for (const sheetSummary of parsed.sheetSummaries) {
    if (sheetSummary.items.length === 0) continue;
    const packageId = packageIdMap.get(
      `${sheetSummary.setId}::${sheetSummary.moduleKey}`,
    );
    if (!packageId) {
      throw new Error(
        `Missing saved package_id for ${sheetSummary.setId} / ${sheetSummary.moduleKey}`,
      );
    }

    const batchSize = 100;
    for (let idx = 0; idx < sheetSummary.items.length; idx += batchSize) {
      const batch = sheetSummary.items.slice(idx, idx + batchSize).map((item) => ({
        ...item,
        package_id: packageId,
      }));
      await supabaseRest(
        supabaseUrl,
        serviceRoleKey,
        "test_items?on_conflict=set_id,item_uid,package_version",
        {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(batch),
        },
      );
    }
  }

  console.log(JSON.stringify({ ...summary, status: "ingested" }, null, 2));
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
