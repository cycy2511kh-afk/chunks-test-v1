import fs from "node:fs";
import zlib from "node:zlib";

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;

function readZipEntries(buffer) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid XLSX file: ZIP End of Central Directory not found.");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  const entries = new Map();
  let offset = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CD_SIGNATURE) {
      throw new Error("Invalid XLSX file: corrupt ZIP central directory.");
    }

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const fileNameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);

    const fileName = buffer
      .subarray(offset + 46, offset + 46 + fileNameLen)
      .toString("utf8");

    offset += 46 + fileNameLen + extraLen + commentLen;

    entries.set(fileName, {
      compressionMethod,
      compressedSize,
      localHeaderOffset,
    });
  }

  return {
    readText(entryPath) {
      const normalized = entryPath.replace(/^\/+/, "");
      const entry = entries.get(normalized);
      if (!entry) return null;

      const lfh = entry.localHeaderOffset;
      if (lfh + 30 > buffer.length || buffer.readUInt32LE(lfh) !== LFH_SIGNATURE) {
        throw new Error(`Invalid XLSX entry local header: ${normalized}`);
      }
      const lfhNameLen = buffer.readUInt16LE(lfh + 26);
      const lfhExtraLen = buffer.readUInt16LE(lfh + 28);
      const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen;
      const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);

      if (entry.compressionMethod === 0) {
        return compressed.toString("utf8");
      }
      if (entry.compressionMethod === 8) {
        return zlib.inflateRawSync(compressed).toString("utf8");
      }
      throw new Error(
        `Unsupported ZIP compression method ${entry.compressionMethod} for ${normalized}`,
      );
    },
  };
}

function decodeXmlEntities(text) {
  if (!text || !text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return `&${entity};`;
  });
}

function parseAttributes(attrString) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2]);
  }
  return attrs;
}

function extractTagText(xmlFragment) {
  let out = "";
  const cleaned = xmlFragment.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, "");
  const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let match;
  while ((match = tRegex.exec(cleaned)) !== null) {
    out += decodeXmlEntities(match[1]);
  }
  return out;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const strings = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRegex.exec(xml)) !== null) {
    strings.push(extractTagText(match[1]));
  }
  return strings;
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseWorksheetRows(xml, sharedStrings) {
  const rawRows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowBody = rowMatch[1];
    const rowCells = [];
    let maxCol = -1;

    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = parseAttributes(cellMatch[1]);
      const inner = cellMatch[2] ?? "";
      const ref = attrs.r ?? "";
      const colMatch = ref.match(/^([A-Z]+)/);
      const colIdx = colMatch ? colLettersToIndex(colMatch[1]) : rowCells.length;
      if (colIdx > maxCol) maxCol = colIdx;

      const cellType = attrs.t ?? "";
      let value = "";
      if (cellType === "s") {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        if (vMatch) {
          const sstIdx = Number.parseInt(vMatch[1].trim(), 10);
          value = sharedStrings[sstIdx] ?? "";
        }
      } else if (cellType === "inlineStr") {
        const isMatch = inner.match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/);
        if (isMatch) {
          value = extractTagText(isMatch[1]);
        }
      } else {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        if (vMatch) {
          value = decodeXmlEntities(vMatch[1]);
        }
      }

      rowCells[colIdx] = value;
    }

    if (maxCol >= 0) {
      for (let c = 0; c <= maxCol; c += 1) {
        if (rowCells[c] === undefined) rowCells[c] = "";
      }
      rawRows.push(rowCells);
    }
  }

  if (rawRows.length === 0) return [];

  const headerRow = rawRows[0].map((h) => String(h ?? "").trim());
  const records = [];

  for (let r = 1; r < rawRows.length; r += 1) {
    const cells = rawRows[r];
    let hasValue = false;
    const obj = {};

    for (let c = 0; c < headerRow.length; c += 1) {
      const header = headerRow[c];
      if (!header) continue;
      const val = cells[c] ?? "";
      if (String(val).trim() !== "") {
        hasValue = true;
      }
      obj[header] = val;
    }

    if (hasValue) {
      records.push(obj);
    }
  }

  return records;
}

export function readXlsxWorkbook(filePath) {
  const buffer = fs.readFileSync(filePath);
  const zip = readZipEntries(buffer);

  const workbookXml = zip.readText("xl/workbook.xml");
  if (!workbookXml) {
    throw new Error("Invalid XLSX file: missing xl/workbook.xml.");
  }

  const relsXml = zip.readText("xl/_rels/workbook.xml.rels");
  const relTargets = new Map();
  if (relsXml) {
    const relRegex = /<Relationship\b([^>]*?)\/?>(?:<\/Relationship>)?/g;
    let relMatch;
    while ((relMatch = relRegex.exec(relsXml)) !== null) {
      const attrs = parseAttributes(relMatch[1]);
      if (attrs.Id && attrs.Target) {
        const target = attrs.Target.startsWith("/")
          ? attrs.Target.slice(1)
          : attrs.Target.startsWith("xl/")
            ? attrs.Target
            : `xl/${attrs.Target}`;
        relTargets.set(attrs.Id, target);
      }
    }
  }

  const sharedStrings = parseSharedStrings(zip.readText("xl/sharedStrings.xml"));

  const sheetNames = [];
  const sheets = {};

  const sheetRegex = /<sheet\b([^>]*?)\/?>(?:<\/sheet>)?/g;
  let sheetMatch;
  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseAttributes(sheetMatch[1]);
    const name = attrs.name;
    const rId = attrs["r:id"];
    if (!name || !rId) continue;

    const targetPath = relTargets.get(rId);
    if (!targetPath) continue;

    const sheetXml = zip.readText(targetPath);
    if (!sheetXml) continue;

    sheetNames.push(name);
    sheets[name] = parseWorksheetRows(sheetXml, sharedStrings);
  }

  return { sheetNames, sheets };
}
