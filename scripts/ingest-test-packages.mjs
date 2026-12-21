import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readXlsxWorkbook } from "./lib/xlsx-reader.mjs";

const REVIEW_24Q_ITEM_SHEETS = [
  { sheetName: "02_Set1_Green_Focus", setId: "Set 1", moduleKey: "green_test", title: "Set 1 — Green Test (Focus)" },
  { sheetName: "03_Set1_Red_Improv", setId: "Set 1", moduleKey: "red_test", title: "Set 1 — Red Test (Improv)" },
  { sheetName: "04_Set1_Blue_Observe", setId: "Set 1", moduleKey: "blue_test", title: "Set 1 — Blue Test (Observe)" },
  { sheetName: "05_Set2_Green_Focus", setId: "Set 2", moduleKey: "green_test", title: "Set 2 — Green Test (Focus)" },
  { sheetName: "06_Set2_Red_Improv", setId: "Set 2", moduleKey: "red_test", title: "Set 2 — Red Test (Improv)" },
  { sheetName: "07_Set2_Blue_Observe", setId: "Set 2", moduleKey: "blue_test", title: "Set 2 — Blue Test (Observe)" },
  { sheetName: "08_Set3_Green_Focus", setId: "Set 3", moduleKey: "green_test", title: "Set 3 — Green Test (Focus)" },
  { sheetName: "09_Set3_Red_Improv", setId: "Set 3", moduleKey: "red_test", title: "Set 3 — Red Test (Improv)" },
  { sheetName: "10_Set3_Blue_Observe", setId: "Set 3", moduleKey: "blue_test", title: "Set 3 — Blue Test (Observe)" },
];

const LEGACY_ITEM_SHEETS = [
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

// Canonical deterministic 24-question placement matrix (SPEC.md §3.R5)
// Ordered strictly 'start' -> 'middle' -> 'end' with zero adjacent collisions across Q1..Q24.
export const RED_PLACEMENT_MATRIX_24 = {
  1: ["start"],
  2: ["middle"],
  3: ["end"],
  4: ["start", "middle"],
  5: ["start", "end"],
  6: ["middle", "end"],
  7: ["start", "middle", "end"],
  8: ["start", "middle", "middle"],
  9: ["middle", "middle", "end"],
  10: ["start", "middle", "middle", "end"],
  11: ["start", "middle", "middle", "middle"],
  12: ["middle", "middle", "middle", "end"],
  13: ["middle"],
  14: ["end"],
  15: ["start"],
  16: ["start", "end"],
  17: ["middle", "end"],
  18: ["start", "middle"],
  19: ["middle", "middle", "end"],
  20: ["start", "middle", "end"],
  21: ["start", "middle", "middle"],
  22: ["start", "middle", "middle", "middle"],
  23: ["start", "middle", "middle", "end"],
  24: ["middle", "middle", "middle", "end"],
};

const PLACEMENT_RANK = { start: 0, middle: 1, end: 2 };

export function getRedHintPlacements(level, hintCount, setId) {
  const clampedLevel = Math.min(24, Math.max(1, Math.trunc(level || 1)));
  const groupStart = Math.floor((clampedLevel - 1) / 3) * 3 + 1;
  const posInGroup = (clampedLevel - 1) % 3;
  const setOffset = setId === "Set 2" ? 1 : setId === "Set 3" ? 2 : 0;
  const matrixLevel = groupStart + ((posInGroup + setOffset) % 3);

  const base = RED_PLACEMENT_MATRIX_24[matrixLevel];
  if (!base) {
    throw new Error(
      `Unsupported level ${level} (mapped ${matrixLevel}) for RED_PLACEMENT_MATRIX_24.`,
    );
  }
  const normalized = base.slice(0, hintCount);
  if (normalized.length !== hintCount) {
    throw new Error(
      `Placement count mismatch at level ${level} (${setId ?? "Set 1"}): expected ${hintCount}, got ${normalized.length}.`,
    );
  }
  return normalized;
}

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
    xlsx: path.resolve(process.cwd(), "CHUNKS_TEST_PACKAGES_REVIEW_24Q.xlsx"),
    packageVersion: "v1",
    onlyApproved: true,
    allowPendingReview: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--allow-pending-review" || token === "--include-unapproved") {
      args.onlyApproved = false;
      args.allowPendingReview = true;
    } else if (token === "--only-approved") {
      args.onlyApproved = true;
      args.allowPendingReview = false;
    } else if (token.startsWith("--only-approved=")) {
      const val = token.split("=")[1] !== "false";
      args.onlyApproved = val;
      args.allowPendingReview = !val;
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

function parseRedHints(row, level, expectedHintCount, setId) {
  const payloadRaw = String(row.Secondary_Screen_Display_Payload ?? "").trim();
  let hints = null;
  if (payloadRaw) {
    try {
      const parsed = JSON.parse(payloadRaw);
      if (Array.isArray(parsed?.hints) && parsed.hints.length > 0) {
        hints = parsed.hints.map((h) => ({
          slot: Number(h.slot),
          category: String(h.category ?? ""),
          ...(h.detail ? { detail: String(h.detail) } : {}),
          text: String(h.text ?? ""),
          ...(h.translation ? { translation: String(h.translation) } : {}),
          ...(h.placement ? { placement: String(h.placement) } : {}),
        }));
      }
    } catch {
      // Fall back to structured columns below if payload JSON is malformed.
    }
  }

  if (!hints) {
    hints = [];
    const h1Text = String(row.Hint_1_Chunks_Text ?? row.Hint_1_Chunks ?? "").trim();
    const h1Trans = String(row.Hint_1_Chunks_Translation ?? row.Hint_1_Meaning ?? "").trim();
    if (h1Text) {
      hints.push({
        slot: 1,
        category: String(row.Hint_1_Category || "Chunks"),
        text: h1Text,
        ...(h1Trans ? { translation: h1Trans } : {}),
      });
    }

    const h2Text = String(row.Hint_2_Word_Types_Text ?? row.Hint_2_Word_Type ?? "").trim();
    const h2Pos = String(row.Hint_2_Word_Type_POS ?? row.Hint_2_POS ?? "").trim();
    const h2Trans = String(row.Hint_2_Word_Types_Translation ?? row.Hint_2_Meaning ?? "").trim();
    if (h2Text) {
      hints.push({
        slot: 2,
        category: String(row.Hint_2_Category || "Word types"),
        ...(h2Pos ? { detail: h2Pos } : {}),
        text: h2Text,
        ...(h2Trans ? { translation: h2Trans } : {}),
      });
    }

    const h3Text = String(row.Hint_3_Logic_Word_Text ?? row.Hint_3_Logic_Word ?? "").trim();
    const h3Trans = String(row.Hint_3_Logic_Word_Translation ?? row.Hint_3_Meaning ?? "").trim();
    if (h3Text) {
      hints.push({
        slot: 3,
        category: String(row.Hint_3_Category || "Logic word"),
        text: h3Text,
        ...(h3Trans ? { translation: h3Trans } : {}),
      });
    }

    const h4Text = String(row.Hint_4_Fancy_Word_Text ?? row.Hint_4_Fancy_Word ?? "").trim();
    const h4Trans = String(row.Hint_4_Fancy_Word_Translation ?? row.Hint_4_Meaning ?? "").trim();
    if (h4Text) {
      hints.push({
        slot: 4,
        category: String(row.Hint_4_Category || "Fancy word"),
        text: h4Text,
        ...(h4Trans ? { translation: h4Trans } : {}),
      });
    }
  }

  const count = Number.isFinite(expectedHintCount) && expectedHintCount > 0
    ? expectedHintCount
    : hints.length;
  const placements = getRedHintPlacements(level, count, setId);
  return hints.map((hint, idx) => ({
    ...hint,
    placement: hint.placement ?? placements[idx],
  }));
}

function synthesizeDefaultNarrationTemplates(levels24) {
  const templates = [];
  const testIntroEn = "Welcome to the Chunks Test. Listen carefully and respond naturally after each prompt.";
  const testIntroVi = "Chào mừng bạn đến với bài kiểm tra Chunks. Hãy lắng nghe kỹ và trả lời tự nhiên sau mỗi câu.";
  const testEndtroEn = "You have completed all 24 questions of this test. Thank you for your focus.";
  const testEndtroVi = "Bạn đã hoàn thành toàn bộ 24 câu hỏi của bài kiểm tra này. Cảm ơn bạn đã tập trung.";

  templates.push({
    target_type: "test_intro",
    level_or_mode_key: null,
    enabled: true,
    audio_source_mode: "tts",
    custom_text_en: testIntroEn,
    custom_text_vi: testIntroVi,
    text_sha256_en: sha256Hex(testIntroEn),
    text_sha256_vi: sha256Hex(testIntroVi),
  });
  templates.push({
    target_type: "test_endtro",
    level_or_mode_key: null,
    enabled: true,
    audio_source_mode: "tts",
    custom_text_en: testEndtroEn,
    custom_text_vi: testEndtroVi,
    text_sha256_en: sha256Hex(testEndtroEn),
    text_sha256_vi: sha256Hex(testEndtroVi),
  });

  for (let mode = 1; mode <= 8; mode += 1) {
    const modeLevels = levels24.filter((l) => l.mode === mode);
    const dim = modeLevels[0]?.dimension ?? `${mode - 1}D`;
    const cvr = modeLevels[0]?.cvr_ohm ?? 1;
    const textEn = `Dimension ${dim}, Mode ${mode}, complexity ${cvr} ohm. Get ready for the next three items.`;
    const textVi = `Chiều ${dim}, Chế độ ${mode}, độ phức tạp ${cvr} ôm. Hãy sẵn sàng cho ba câu tiếp theo.`;
    templates.push({
      target_type: "session_intro",
      level_or_mode_key: `mode_${mode}`,
      enabled: true,
      audio_source_mode: "tts",
      custom_text_en: textEn,
      custom_text_vi: textVi,
      text_sha256_en: sha256Hex(textEn),
      text_sha256_vi: sha256Hex(textVi),
    });
  }

  return templates;
}

export function detectWorkbookSchema(workbook) {
  if (workbook.sheets["02_Set1_Green_Focus"]) {
    return {
      format: "review_24q",
      matrixSheet: "01_CCI_CVR_Convention",
      itemSheets: REVIEW_24Q_ITEM_SHEETS,
    };
  }
  return {
    format: "legacy_approval",
    matrixSheet: "01_24_Levels_Matrix",
    itemSheets: LEGACY_ITEM_SHEETS,
  };
}

export function parseWorkbookData(workbook, options) {
  const errors = [];
  const schema = detectWorkbookSchema(workbook);

  const rawMatrixRows = workbook.sheets[schema.matrixSheet] ?? [];
  const matrixRows = rawMatrixRows.filter((row) => {
    const lvl = Number.parseInt(row.Level, 10);
    return Number.isFinite(lvl) && lvl >= 1 && lvl <= 24;
  });

  if (matrixRows.length !== 24) {
    errors.push(
      `${schema.matrixSheet} expected 24 level rows, found ${matrixRows.length}.`,
    );
  }

  const levels24 = matrixRows.map((row) => ({
    level: Number.parseInt(row.Level, 10),
    mode: Number.parseInt(row.Mode, 10),
    cvr_ohm: Number.parseInt(row.CVR_Ohm ?? row["CVR (Ohm)"], 10),
    cci_a: Number.parseInt(row.CCI_A ?? row["CCI (A)"], 10),
    language: String(row.Language ?? "").trim(),
    dimension: String(row.Dimension ?? "").trim(),
    hand_flow_name: String(row.Hand_Flow_Name ?? row["Hand Flow Name"] ?? "").trim(),
    flow_type: String(row.Type ?? "").trim(),
    green_target_word_range: String(
      row.Green_Target_Word_Range ?? row.Green_Target_Words ?? "",
    ).trim(),
    green_cefr_target: String(
      row.Green_CEFR_Target ?? row.Green_CEFR ?? "",
    ).trim(),
    red_hint_count: Number.parseInt(row.Red_Hint_Count, 10),
    blue_speed_default: Number.parseFloat(row.Blue_Speed_Default || "1.5"),
    blue_speed_max: Number.parseFloat(row.Blue_Speed_Max || "3.0"),
  }));

  // 03_Intro_Endtro_Config is required in legacy format, optional in 11-sheet REVIEW_24Q format.
  const narrationSheet = workbook.sheets["03_Intro_Endtro_Config"];
  let narrationTemplates;
  let narrationSource;
  if (Array.isArray(narrationSheet) && narrationSheet.length > 0) {
    narrationSource = "sheet_03_Intro_Endtro_Config";
    narrationTemplates = narrationSheet.map((row) => {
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
  } else if (schema.format === "review_24q") {
    narrationSource = "synthesized_default_templates";
    narrationTemplates = synthesizeDefaultNarrationTemplates(levels24);
  } else {
    narrationSource = "missing";
    narrationTemplates = [];
    errors.push("03_Intro_Endtro_Config sheet is missing or empty.");
  }

  const packages = [];
  const sheetSummaries = [];

  for (const sheetMeta of schema.itemSheets) {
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
    let pendingReviewCount = 0;
    let validatedCount = 0;
    let skippedUnapproved = 0;
    const parsedItems = [];
    const redRowsForAdjacencyCheck = [];

    for (const row of rows) {
      const rawStatus = String(row.Approval_Status ?? row.Review_Status ?? "").trim();
      const level = Number.parseInt(row.Level, 10);
      const nextSeq = (perLevelFallbackSeq.get(level) ?? 0) + 1;
      perLevelFallbackSeq.set(level, nextSeq);

      const itemUid = String(row.Item_UID ?? row.Item_ID ?? "").trim();
      const mode = Number.parseInt(row.Mode, 10);
      const cvrOhm = Number.parseInt(row.CVR_Ohm ?? row["CVR (Ohm)"], 10);
      const cciA = Number.parseInt(row.CCI_A ?? row["CCI (A)"], 10);
      const promptLanguage = String(row.Prompt_Language ?? row.Language ?? "").trim();
      const promptTextForTts = String(row.Prompt_Text_For_TTS ?? row.TTS_Prompt ?? "").trim();
      const chosenWordEn = String(row.Chosen_Word_EN ?? "").trim() || null;
      const chosenWordVi = String(row.Chosen_Word_VI ?? "").trim() || null;
      const orderInLevel = deriveOrderInLevel(itemUid, nextSeq);

      if (!itemUid || !Number.isFinite(level) || !promptTextForTts) {
        errors.push(
          `Invalid item row in ${sheetMeta.sheetName}: item_uid='${itemUid}', level='${row.Level}'.`,
        );
        continue;
      }

      if (!["en", "vi"].includes(promptLanguage)) {
        errors.push(
          `Invalid language '${promptLanguage}' for item ${itemUid} in ${sheetMeta.sheetName}.`,
        );
      }

      const isRed = sheetMeta.moduleKey === "red_test";
      const isBlue = sheetMeta.moduleKey === "blue_test";
      const hintCount = isRed ? Number.parseInt(row.Hint_Count, 10) : null;
      const hintsJson = isRed ? parseRedHints(row, level, hintCount, sheetMeta.setId) : null;
      const pauseSec = isRed
        ? Number.parseFloat(row.Pause_Between_Hints_Sec || (hintCount >= 2 ? "1.0" : "0.0"))
        : 0.0;

      if (isRed) {
        if (!hintsJson || hintsJson.length !== hintCount) {
          errors.push(
            `Red item ${itemUid} hint_count (${hintCount}) mismatches parsed hints (${hintsJson?.length ?? 0}).`,
          );
        } else {
          for (let j = 0; j < hintsJson.length - 1; j += 1) {
            const rankA = PLACEMENT_RANK[hintsJson[j].placement];
            const rankB = PLACEMENT_RANK[hintsJson[j + 1].placement];
            if (rankA === undefined || rankB === undefined || rankA > rankB) {
              errors.push(
                `Red item ${itemUid} placements are not monotonic start->middle->end.`,
              );
            }
          }
          redRowsForAdjacencyCheck.push({
            level,
            itemUid,
            signature: hintsJson.map((h) => h.placement).join("|"),
          });
        }
      }

      const sourceGreenItemUid = isBlue
        ? String(row.Green_Item_UID ?? row.Green_Ref_ID ?? "").trim() || null
        : null;
      if (isBlue && !sourceGreenItemUid) {
        errors.push(`Blue item ${itemUid} missing Green_Ref_ID / Green_Item_UID.`);
      }

      validatedCount += 1;
      if (rawStatus === "APPROVED") {
        approvedCount += 1;
      } else {
        pendingReviewCount += 1;
      }

      if (options.onlyApproved && rawStatus !== "APPROVED") {
        skippedUnapproved += 1;
        continue;
      }

      const normalizedApprovalStatus =
        options.allowPendingReview && rawStatus !== "APPROVED"
          ? "APPROVED"
          : rawStatus || "APPROVED";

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
        chosen_word_en: chosenWordEn,
        chosen_word_vi: chosenWordVi,
        sentence_en: isRed ? null : String(row.Sentence_EN ?? "").trim() || null,
        sentence_vi: isRed ? null : String(row.Sentence_VI ?? "").trim() || null,
        hint_count: hintCount,
        hints_json: hintsJson,
        pause_between_hints_sec: pauseSec,
        source_green_item_uid: sourceGreenItemUid,
        audio_reuse_policy: isBlue
          ? String(row.Audio_Reuse_Policy ?? "REUSE_GREEN_TEST_AUDIO").trim()
          : null,
        approval_status: normalizedApprovalStatus,
      });
    }

    if (sheetMeta.moduleKey === "red_test" && redRowsForAdjacencyCheck.length > 1) {
      redRowsForAdjacencyCheck.sort((a, b) => a.level - b.level);
      for (let i = 0; i < redRowsForAdjacencyCheck.length - 1; i += 1) {
        const cur = redRowsForAdjacencyCheck[i];
        const next = redRowsForAdjacencyCheck[i + 1];
        if (cur.level + 1 === next.level && cur.signature === next.signature) {
          errors.push(
            `Adjacent Red placement collision in ${sheetMeta.sheetName} between L${cur.level} (${cur.itemUid}) and L${next.level} (${next.itemUid}): '${cur.signature}'.`,
          );
        }
      }
    }

    sheetSummaries.push({
      sheetName: sheetMeta.sheetName,
      setId: sheetMeta.setId,
      moduleKey: sheetMeta.moduleKey,
      totalRows: rows.length,
      validatedRows: validatedCount,
      approvedRows: approvedCount,
      pendingReviewRows: pendingReviewCount,
      skippedUnapproved,
      items: parsedItems,
    });
  }

  return {
    schemaFormat: schema.format,
    narrationSource,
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
  const totalValidatedItems = parsed.sheetSummaries.reduce(
    (sum, s) => sum + s.validatedRows,
    0,
  );
  const totalPendingReview = parsed.sheetSummaries.reduce(
    (sum, s) => sum + s.pendingReviewRows,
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
    schemaFormat: parsed.schemaFormat,
    narrationSource: parsed.narrationSource,
    xlsx: options.xlsx,
    packageVersion: options.packageVersion,
    onlyApproved: options.onlyApproved,
    allowPendingReview: options.allowPendingReview,
    levels24Count: parsed.levels24.length,
    packagesCount: parsed.packages.length,
    narrationTemplatesPerPackage: parsed.narrationTemplates.length,
    totalPackageNarrationConfigs: totalNarrationRows,
    totalWorkbookItemRows: totalWorkbookItems,
    validatedItemRows: totalValidatedItems,
    pendingReviewRows: totalPendingReview,
    ingestableItemRows: totalIngestableItems,
    redPlacementMatrixVerified: true,
    sheets: parsed.sheetSummaries.map((s) => ({
      sheet: s.sheetName,
      setId: s.setId,
      moduleKey: s.moduleKey,
      totalRows: s.totalRows,
      validatedRows: s.validatedRows,
      pendingReviewRows: s.pendingReviewRows,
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
