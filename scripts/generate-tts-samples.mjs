import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const DEFAULT_VOICE = "Callirrhoe";

const SAMPLE_TEXTS = [
  {
    language: "en",
    itemId: "S1-GRN-01",
    text: "She looked calm and professional at work.",
  },
  {
    language: "vi",
    itemId: "S1-GRN-13",
    text: "Nhà phân tích vừa kiểm chứng giả thuyết mới.",
  },
];

const CANDIDATE_MODELS = [
  {
    requestedModel: "gemini-3.8-flash-tts",
    apiMethod: "interactions",
  },
  {
    requestedModel: "gemini-3.8-flash-lite-tts",
    apiMethod: "interactions",
  },
  {
    requestedModel: "gemini-3.1-flash-tts-preview",
    apiMethod: "generateContent",
  },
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

function parseSampleRateFromMimeType(mimeType) {
  const match = String(mimeType ?? "").match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

function hasRiffWaveHeader(buffer) {
  return (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WAVE"
  );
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
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM format = 1
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function estimateWavDurationMs(wavBuffer) {
  if (!hasRiffWaveHeader(wavBuffer) || wavBuffer.length < 44) return null;
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 8 + 16 <= wavBuffer.length) {
      byteRate = wavBuffer.readUInt32LE(offset + 8 + 8);
    } else if (chunkId === "data") {
      dataSize = chunkSize;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  if (byteRate > 0 && dataSize > 0) {
    return Math.round((dataSize / byteRate) * 1000);
  }
  return null;
}

function normalizeAudioBufferToWav(rawBuffer, mimeType) {
  if (hasRiffWaveHeader(rawBuffer)) {
    return rawBuffer;
  }
  const sampleRate = parseSampleRateFromMimeType(mimeType);
  return wrapPcm16AsWav(rawBuffer, sampleRate, 1, 16);
}

async function synthesizeViaInteractions(client, { model, text, voice }) {
  const interaction = await client.interactions.create({
    model,
    input: [
      {
        type: "user_input",
        content: [
          {
            type: "text",
            text,
          },
        ],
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
    throw new Error(
      `Interactions response missing output_audio.data for model=${model} (status=${interaction?.status ?? "unknown"})`,
    );
  }

  const rawBuffer = Buffer.from(audioData, "base64");
  const wavBuffer = normalizeAudioBufferToWav(rawBuffer, mimeType);
  return {
    wavBuffer,
    mimeType: "audio/wav",
    sourceMimeType: mimeType,
    usedModel: interaction?.model ?? model,
  };
}

async function synthesizeViaGenerateContent(client, { model, text, voice }) {
  const response = await client.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [{ text }],
      },
    ],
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
  const sourceMimeType = inlineData?.mimeType ?? "audio/L16;codec=pcm;rate=24000";

  if (!base64Data) {
    throw new Error(`generateContent response missing audio inlineData for model=${model}`);
  }

  const rawBuffer = Buffer.from(base64Data, "base64");
  const wavBuffer = normalizeAudioBufferToWav(rawBuffer, sourceMimeType);
  return {
    wavBuffer,
    mimeType: "audio/wav",
    sourceMimeType,
    usedModel: response?.modelVersion ?? model,
  };
}

function parseCliArgs(argv) {
  const args = {
    outputDir: path.resolve(process.cwd(), "tts-samples"),
    voice: DEFAULT_VOICE,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--output-dir" && argv[i + 1]) {
      args.outputDir = path.resolve(argv[++i]);
    } else if (token.startsWith("--output-dir=")) {
      args.outputDir = path.resolve(token.slice("--output-dir=".length));
    } else if (token === "--voice" && argv[i + 1]) {
      args.voice = argv[++i].trim() || DEFAULT_VOICE;
    } else if (token.startsWith("--voice=")) {
      args.voice = token.slice("--voice=".length).trim() || DEFAULT_VOICE;
    }
  }
  return args;
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  loadDotEnvIfPresent(path.resolve(process.cwd(), ".env"));

  if (options.dryRun) {
    const planned = [];
    for (const candidate of CANDIDATE_MODELS) {
      for (const sample of SAMPLE_TEXTS) {
        const fileName = `${candidate.requestedModel}_${sample.language}.wav`;
        planned.push({
          requestedModel: candidate.requestedModel,
          apiMethod: candidate.apiMethod,
          voice: options.voice,
          language: sample.language,
          sampleItemId: sample.itemId,
          filePath: path.join(options.outputDir, fileName),
        });
      }
    }
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          voice: options.voice,
          sampleCount: planned.length,
          ttsApiCallsExecuted: 0,
          filesWritten: 0,
          planned,
        },
        null,
        2,
      ),
    );
    return;
  }

  const apiKey = (
    process.env.GOOGLE_TTS_API_KEY ??
    process.env.GEMINI_API_KEY ??
    ""
  ).trim();
  if (!apiKey) {
    throw new Error(
      "Missing GOOGLE_TTS_API_KEY or GEMINI_API_KEY in environment / local .env.",
    );
  }

  fs.mkdirSync(options.outputDir, { recursive: true });

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta" },
  });

  const entries = [];
  for (const candidate of CANDIDATE_MODELS) {
    for (const sample of SAMPLE_TEXTS) {
      const fileName = `${candidate.requestedModel}_${sample.language}.wav`;
      const filePath = path.join(options.outputDir, fileName);

      try {
        const result =
          candidate.apiMethod === "interactions"
            ? await synthesizeViaInteractions(client, {
                model: candidate.requestedModel,
                text: sample.text,
                voice: options.voice,
              })
            : await synthesizeViaGenerateContent(client, {
                model: candidate.requestedModel,
                text: sample.text,
                voice: options.voice,
              });

        fs.writeFileSync(filePath, result.wavBuffer);
        const durationMs = estimateWavDurationMs(result.wavBuffer);

        entries.push({
          requestedModel: candidate.requestedModel,
          usedModel: result.usedModel,
          apiMethod: candidate.apiMethod,
          voice: options.voice,
          language: sample.language,
          sampleItemId: sample.itemId,
          text: sample.text,
          fileName,
          filePath,
          mimeType: result.mimeType,
          sourceMimeType: result.sourceMimeType,
          byteSize: result.wavBuffer.byteLength,
          durationMs,
          status: "ok",
          error: null,
        });
      } catch (err) {
        entries.push({
          requestedModel: candidate.requestedModel,
          usedModel: null,
          apiMethod: candidate.apiMethod,
          voice: options.voice,
          language: sample.language,
          sampleItemId: sample.itemId,
          text: sample.text,
          fileName,
          filePath: null,
          mimeType: null,
          sourceMimeType: null,
          byteSize: 0,
          durationMs: null,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    voice: options.voice,
    totalAttempted: entries.length,
    succeeded: entries.filter((e) => e.status === "ok").length,
    failed: entries.filter((e) => e.status === "error").length,
    samples: entries,
  };

  const manifestPath = path.join(options.outputDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  console.log(JSON.stringify({ manifestPath, ...manifest }, null, 2));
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
