import React, { useMemo, useState } from 'react';
import { Gauge, GitBranch, Layers, Sparkles } from 'lucide-react';
import {
  AUDIO_RATE_MIN,
  BLUE_SPEED_DEFAULT,
  BLUE_SPEED_MAX,
  BLUE_SPEED_PRESETS,
  TEST_LEVELS_24,
} from '../../lib/test-catalog-preview';
import { DEFAULT_NARRATION_TEMPLATES } from '../../lib/narration-resolver';

const RED_HINT_MAPPING: Array<{
  cvr: 1 | 3 | 5 | 7;
  hints: 1 | 2 | 3 | 4;
  slots: string;
  pause: string;
}> = [
  { cvr: 1, hints: 1, slots: '1: Chunks', pause: '0.0s (single hint)' },
  {
    cvr: 3,
    hints: 2,
    slots: '1: Chunks · 2: Word types (POS badge)',
    pause: '1.0s (1000ms)',
  },
  {
    cvr: 5,
    hints: 3,
    slots: '1: Chunks · 2: Word types · 3: Logic word',
    pause: '1.0s (1000ms)',
  },
  {
    cvr: 7,
    hints: 4,
    slots: '1: Chunks · 2: Word types · 3: Logic word · 4: Fancy word',
    pause: '1.0s (1000ms)',
  },
];

export const AdminTestRulesTab: React.FC = () => {
  const [langFilter, setLangFilter] = useState<'all' | 'en' | 'vi'>('all');
  const [flowFilter, setFlowFilter] = useState<
    'all' | 'Blow' | 'Flow' | 'Chunks'
  >('all');
  const [cvrFilter, setCvrFilter] = useState<'all' | 1 | 3 | 5 | 7>('all');

  const filteredLevels = useMemo(() => {
    return TEST_LEVELS_24.filter((spec) => {
      if (langFilter !== 'all' && spec.language !== langFilter) return false;
      if (flowFilter !== 'all' && spec.flowType !== flowFilter) return false;
      if (cvrFilter !== 'all' && spec.cvrOhm !== cvrFilter) return false;
      return true;
    });
  }, [cvrFilter, flowFilter, langFilter]);

  return (
    <div className="space-y-4" data-testid="admin-rules-tab">
      {/* 24-Level Matrix Table */}
      <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        <div className="min-h-10 px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              24-Level Test Matrix (Modes 1–8 · 0D–7D)
            </h2>
            <p className="text-[11px] text-slate-500">
              Canonical level parameters: Mode, Level, CCI (A), CVR (Ω),
              Dimension, Hand Flow Name, Flow Type, Prompt Language, Red Hints,
              and Blue Speed bounds
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {filteredLevels.length} / {TEST_LEVELS_24.length} levels
          </span>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">
              Language:
            </span>
            <div
              role="group"
              aria-label="Filter matrix by language"
              className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200"
            >
              {(
                [
                  { id: 'all', label: 'All (24)' },
                  { id: 'en', label: 'EN (L1–12)' },
                  { id: 'vi', label: 'VI (L13–24)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={langFilter === opt.id}
                  onClick={() => setLangFilter(opt.id)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    langFilter === opt.id
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">
              Type:
            </span>
            <div
              role="group"
              aria-label="Filter matrix by flow type"
              className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200"
            >
              {(['all', 'Blow', 'Flow', 'Chunks'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={flowFilter === type}
                  onClick={() => setFlowFilter(type)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    flowFilter === type
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {type === 'all' ? 'All' : type}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">
              CVR (Ω):
            </span>
            <div
              role="group"
              aria-label="Filter matrix by CVR"
              className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200"
            >
              {(['all', 1, 3, 5, 7] as const).map((cvr) => (
                <button
                  key={String(cvr)}
                  type="button"
                  aria-pressed={cvrFilter === cvr}
                  onClick={() => setCvrFilter(cvr)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors font-mono ${
                    cvrFilter === cvr
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cvr === 'all' ? 'All' : `${cvr}Ω`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2 whitespace-nowrap">Level</th>
                <th className="px-3 py-2 whitespace-nowrap">Mode</th>
                <th className="px-3 py-2 whitespace-nowrap">Dim</th>
                <th className="px-3 py-2 whitespace-nowrap">Lang</th>
                <th className="px-3 py-2 whitespace-nowrap text-right">
                  CVR (Ω)
                </th>
                <th className="px-3 py-2 whitespace-nowrap text-right">
                  CCI (A)
                </th>
                <th className="px-3 py-2 whitespace-nowrap">Hand Flow Name</th>
                <th className="px-3 py-2 whitespace-nowrap">Type</th>
                <th className="px-3 py-2 whitespace-nowrap">
                  Green Target (Words · CEFR)
                </th>
                <th className="px-3 py-2 whitespace-nowrap text-center">
                  Red Hints
                </th>
                <th className="px-3 py-2 whitespace-nowrap text-right">
                  Blue Speed
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLevels.map((spec) => (
                <tr key={spec.level} className="hover:bg-slate-50/80">
                  <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                    L{spec.level}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                    M{spec.mode}
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-700 whitespace-nowrap">
                    {spec.dimension}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        spec.language === 'en'
                          ? 'bg-sky-50 text-sky-800 border border-sky-200'
                          : 'bg-violet-50 text-violet-800 border border-violet-200'
                      }`}
                    >
                      {spec.language}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-800 text-right tabular-nums">
                    {spec.cvrOhm}Ω
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-800 text-right tabular-nums">
                    {spec.cciA}A
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                    {spec.handFlowName}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        spec.flowType === 'Blow'
                          ? 'bg-amber-50 text-amber-800'
                          : spec.flowType === 'Flow'
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-indigo-50 text-indigo-800'
                      }`}
                    >
                      {spec.flowType}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                    <span>{spec.greenTargetWordRange}</span>
                    <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      {spec.greenCefrTarget}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center whitespace-nowrap">
                    <span className="inline-flex items-center justify-center rounded-md bg-red-50 border border-red-200 px-2 py-0.5 font-mono text-[11px] font-bold text-red-800">
                      {spec.redHintCount}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-700 text-right whitespace-nowrap">
                    {spec.blueSpeedDefault.toFixed(1)}x /{' '}
                    {spec.blueSpeedMax.toFixed(1)}x
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Module & Narration Rules Reference Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Red Hints Rule Card */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-red-700 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Red Test Hints &amp; Pause Rules
            </h3>
          </div>
          <div className="p-4 space-y-3 text-xs text-slate-600 flex-1">
            <p>
              Red Test hint count scales directly with level{' '}
              <strong className="text-slate-900">CVR (Ω)</strong>:
            </p>
            <div className="space-y-1.5">
              {RED_HINT_MAPPING.map((row) => (
                <div
                  key={row.cvr}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 space-y-0.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">
                      CVR {row.cvr}Ω → {row.hints}{' '}
                      {row.hints === 1 ? 'hint' : 'hints'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {row.pause}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">{row.slots}</div>
                </div>
              ))}
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
              <li>
                SSML break{' '}
                <code className="font-mono bg-slate-100 px-1 rounded">
                  1.0s (1000ms)
                </code>{' '}
                inserted between hints when <code>hintCount ≥ 2</code>.
              </li>
              <li>
                Hint 2 POS prefix (<code>Noun:</code>, <code>Verb:</code>,{' '}
                <code>Adjective:</code>, <code>Adverb:</code>) is stripped from
                spoken TTS and shown as a separate <strong>detail</strong> badge.
              </li>
              <li>
                Student Companion Screen displays active hints only — zero
                translations, zero scores, zero teacher color dots.
              </li>
            </ul>
          </div>
        </section>

        {/* Blue Speed Rule Card */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-sky-700 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Blue Test Playback Speed Rules
            </h3>
          </div>
          <div className="p-4 space-y-3 text-xs text-slate-600 flex-1">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-center">
                <div className="text-[10px] font-semibold uppercase text-sky-700">
                  Default
                </div>
                <div className="font-mono text-base font-bold text-sky-900">
                  {BLUE_SPEED_DEFAULT.toFixed(1)}x
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-center">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Max Cap
                </div>
                <div className="font-mono text-base font-bold text-slate-900">
                  {BLUE_SPEED_MAX.toFixed(1)}x
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-center">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Min Clamp
                </div>
                <div className="font-mono text-base font-bold text-slate-900">
                  {AUDIO_RATE_MIN.toFixed(1)}x
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                6 Live Playback Presets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BLUE_SPEED_PRESETS.map((rate) => {
                  const isDefault = rate === BLUE_SPEED_DEFAULT;
                  const isMax = rate === BLUE_SPEED_MAX;
                  return (
                    <span
                      key={rate}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-semibold ${
                        isDefault
                          ? 'border-sky-300 bg-sky-50 text-sky-800'
                          : isMax
                          ? 'border-red-200 bg-red-50 text-red-800'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>{rate === 1.25 ? '1.25x' : `${rate.toFixed(1)}x`}</span>
                      {isDefault && (
                        <span className="text-[9px] font-sans uppercase">
                          default
                        </span>
                      )}
                      {isMax && (
                        <span className="text-[9px] font-sans uppercase">
                          max
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-[11px] space-y-1">
              <div className="font-semibold text-slate-800 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-sky-600" />
                <span>Green / Blue 1:1 Content Parity</span>
              </div>
              <p className="text-slate-600">
                Blue Test mirrors Green Test items 1:1 via{' '}
                <code className="font-mono">sourceGreenItemUid</code>, keeping
                identical EN/VI sentences while elevating playback speed for
                Observe scoring.
              </p>
            </div>
          </div>
        </section>

        {/* Narration Resolution Rule Card */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Narration Resolution Rules
            </h3>
          </div>
          <div className="p-4 space-y-3 text-xs text-slate-600 flex-1">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                Precedence Chain (Highest → Lowest)
              </div>
              <ol className="space-y-1.5">
                <li className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5">
                  <div className="font-semibold text-emerald-900">
                    1. Session Override
                  </div>
                  <div className="text-[11px] text-emerald-800/80">
                    For <code>session_intro</code>: checks{' '}
                    <code className="font-mono">level_N</code> first, then{' '}
                    <code className="font-mono">mode_M</code>.
                  </div>
                </li>
                <li className="rounded-lg border border-sky-200 bg-sky-50/60 px-2.5 py-1.5">
                  <div className="font-semibold text-sky-900">
                    2. Package Config
                  </div>
                  <div className="text-[11px] text-sky-800/80">
                    Scoped per <code>Set × Module</code>; checks{' '}
                    <code className="font-mono">level_N</code> →{' '}
                    <code className="font-mono">mode_M</code>.
                  </div>
                </li>
                <li className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <div className="font-semibold text-slate-800">
                    3. Default Template
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Built-in bilingual fallback when no custom rule exists.
                  </div>
                </li>
              </ol>
            </div>

            <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
              <li>
                <strong>Language routing:</strong> Modes 1–4 (L1–12) resolve{' '}
                <strong>EN</strong>; Modes 5–8 (L13–24) resolve{' '}
                <strong>VI</strong>.
              </li>
              <li>
                <strong>Staleness check:</strong> <code>tts</code> compares text
                SHA-256 against audio asset SHA-256;{' '}
                <code>custom_upload</code> always bypasses staleness.
              </li>
              <li>
                <strong>Default Intro (EN):</strong>{' '}
                <span className="italic text-slate-500">
                  &ldquo;{DEFAULT_NARRATION_TEMPLATES.test_intro.en}&rdquo;
                </span>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
