# Architecture Proposal: Separating Test Results (`Result`) from Live Observe `Analysis`

## 1. Problem Statement & Domain Split

Previously, `chunks-lms-new` routed **all** saved sessions—both unstructured **Live Observe** classroom sessions (`!session.moduleKey`) and structured **24-Question Diagnostic Tests** (`green_test`, `red_test`, `blue_test` where `Boolean(session.moduleKey)`)—into a single `AnalysisView` (`/teacher/analysis`).

Mixing these two distinct workflows caused two structural issues:
1. **Metric Dilution & Analytical Noise:** Live Observe KPIs (`RFC`, `%c`, `%R1`, `%R2`, `n mean`, longitudinal `AnalysisChartsPanel` trends) represent freeform classroom observation telemetry. Including structured 24Q diagnostic runs (`Set 1–3`, `0D–7D` fixed progression) in aggregate Live Observe charts distorts longitudinal classroom averages.
2. **Missing Test-Specific Diagnostic Matrix:** Structured tests follow a canonical 24-level matrix (`0D–7D`, Modes `1–8`, CVR `1/3/5/7 Ω`, CCI `1–16 A`, Hand Flow names, `Set 1–3`, and playback speed). Teachers reviewing a completed test need a dedicated **Test Results** view displaying the `0D–7D` / `1–24` diagnostic grid and run metadata (`Module`, `Set`, `Speed`, `X/24` completion), rather than generic time-range classroom charts.

---

## 2. Proposed Separation Architecture

### 2.1 Session Scope Partitioning (`src/lib/session-scope.ts`)

Sessions remain persisted in `scoring_sessions` and `scoring_attempts` with no breaking database migration. Discrimination is pure and deterministic on `ObserveSession.moduleKey`:

| Scope | Predicate | Criteria | Destination View |
|---|---|---|---|
| **Test Results (`Result`)** | `isTestResultSession(s)` | `Boolean(s.moduleKey)` (`green_test` \| `red_test` \| `blue_test`) | `TestResultsView` (`/teacher/results`) |
| **Live Observe (`Analysis`)** | `isObserveAnalysisSession(s)` | `!s.moduleKey` (`undefined` / `null`) | `AnalysisView` (`/teacher/analysis`) |

`partitionSessionsByScope(sessions)` splits `visibleSessions` once in `App.tsx` into `{ testResultSessions, observeSessions }`:
- `AnalysisView` receives **only** `observeSessions` (and defensively filters with `isObserveAnalysisSession`).
- `TestResultsView` receives **only** `testResultSessions` (and defensively filters with `isTestResultSession`).

### 2.2 Navigation & Routing (`src/types/scoring.ts`, `src/App.tsx`, `Sidebar.tsx`, `MobileNavBars.tsx`)

- **`TeacherNavView`:** Extended with `'results'` alongside `'students' | 'live' | 'analysis' | 'test_green' | 'test_red' | 'test_blue'`.
- **Routes:**
  - `/teacher/results` (and `/results`) → `teacherView = 'results'`
    - Query params: `?student=<id>&session=<id>&module=<green_test|red_test|blue_test>&set=<Set 1|Set 2|Set 3>`
  - `/teacher/analysis` (and `/analysis`) → `teacherView = 'analysis'`
    - Query params: `?student=<id>&session=<id>`
- **Navigation Badges:**
  - `Test Results` nav item displays `resultSessionCount` (`testResultSessions.length`).
  - `Analysis` nav item displays `sessionCount` (`observeSessions.length`).
- **Student Card Entry Points (`MyStudentsView.tsx`):**
  - Keep `Analysis` button (`onOpenStudentAnalysis`) jumping to `/teacher/analysis?student=<id>` (Live Observe).
  - Add `Results` button (`onOpenStudentResults`) jumping to `/teacher/results?student=<id>` (24Q Test Results).

### 2.3 Post-Save Routing & Lifecycle Parity (`src/App.tsx`)

When `handleFinishAndSave` saves an `activeSession`:
1. **Structured Test (`Boolean(activeSession.moduleKey)`):**
   - Navigates to `teacherView = 'results'`.
   - Sets `resultsStudentId` to the test's student, `resultsSessionId` to `savedSession.id`, and resets `resultsModuleFilter` / `resultsSetFilter` to `'all'` (ensuring the newly saved run is immediately visible and selected).
2. **Live Observe (`!activeSession.moduleKey`):**
   - Preserves existing behavior: navigates to `teacherView = 'analysis'`, `analysisStudentId`, `analysisTimeScope = 'single'`, `analysisSessionId = savedSession.id`.

State lifecycle parity is maintained across:
- **`hydrateUserWorkspace`:** Validates `?student=` against loaded `students` and `?session=` against scoped sessions (`testResultSessions` for `'results'`, `observeSessions` for `'analysis'`), plus optional `?module=` and `?set=` query parameters.
- **`onPopState`:** Synchronizes `resultsStudentId`, `resultsSessionId`, `resultsModuleFilter`, `resultsSetFilter` on browser Back/Forward navigation into `'results'`, and `analysis*` state on `'analysis'`.
- **`handleDeleteSession` & `handleDeleteStudent`:** Clears `resultsSessionId` / resets `resultsStudentId` cleanly alongside `analysisSessionId` / `analysisStudentId` when deleted.

---

## 3. UI & Data Flow Boundaries

```
                 visibleSessions (role & teacher-filtered)
                                   │
                    partitionSessionsByScope()
                     ┌─────────────┴─────────────┐
                     ▼                           ▼
         testResultSessions              observeSessions
         (Boolean(moduleKey))             (!moduleKey)
                     │                           │
                     ▼                           ▼
           TestResultsView                 AnalysisView
       (/teacher/results)              (/teacher/analysis)
   ┌──────────────────────────┐    ┌──────────────────────────┐
   │ • Teacher / Student      │    │ • Teacher / Student      │
   │ • Module / Set / Run     │    │ • Time Scope (All/1/Rng) │
   │ • Module/Set/Speed badge │    │ • KPI Grid (RFC, %c...)  │
   │ • Completed X/24, RFC,   │    │ • 7-Color Bar & Donut    │
   │   %c, Max n              │    │ • Probe Outcome Dist.    │
   │ • 0D–7D / 1–24 Matrix    │    │ • Longitudinal Charts    │
   │ • Saved Test Runs Table  │    │ • By-Session Summary     │
   └──────────────────────────┘    └──────────────────────────┘
```

### 3.1 `TestResultsView` Capabilities
- **Multi-Dimensional Filtering:** Admin Teacher filter (`#results-teacher-select`), Student filter (`#results-student-select`), Module filter (`#results-module-select`: All / Green / Red / Blue), Set filter (`#results-set-select`: All / Set 1 / Set 2 / Set 3), and Session selector (`#results-session-select`).
- **Selected Run Summary Cards:** Module + Set + Playback Speed badge (`1.0x`–`3.0x`), Completed (`X/24`), `RFC`, `%c` (with nearest spectrum band), and `Max n`.
- **`0D–7D` Dimension & `1–24` Level Matrix:** Grouped by `0D` through `7D` from `TEST_LEVELS_24`, displaying each level (`1–24`) colored by `effectiveColor`, hand flow name, flow type (`Blow`/`Flow`/`Chunks`), CVR/CCI specs, `n` depth, and expanded spectrum step trail.
- **Saved Test Runs Table:** Lists all filtered test runs with `Open` (focuses that run) and owner-guarded two-step `Delete` (`!currentUserId || s.teacherId === currentUserId`).

---

## 4. Backward Compatibility & Safety Guarantees

1. **Zero Schema Breaking Changes:** Uses existing `scoring_sessions.module_key`, `set_id`, `test_level`, and `playback_speed` columns. Legacy sessions without `module_key` automatically classify as Live Observe (`isObserveAnalysisSession === true`).
2. **Existing Live Observe Flows & E2E Tests Preserved:**
   - `AnalysisView` retains identical DOM headings (`Analysis · ...`), filter IDs (`#analysis-teacher-select`, `#analysis-student-select`), KPI card labels, and `By-Session Summary` table behavior.
   - `handleFinishAndSave` for Live Observe continues redirecting straight to `Analysis` single-session view.
3. **Admin Read-Only Guard Preserved:** Both `AnalysisView` and `TestResultsView` enforce `canDelete = !currentUserId || s.teacherId === currentUserId` so admins can inspect any teacher's results without deleting another teacher's runs.
