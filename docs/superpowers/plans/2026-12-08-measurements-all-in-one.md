# Measurements all-in-one chart and full timeline values: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show every measurement type on one chart (with per-type chips as filter), and stop cutting off measurement values in the timeline.

**Architecture:** A pure series builder in `chart-data.ts` merges per-type points into flat rows for victory-native (`null` where a type has no value at a time). `MeasurementsSection` gets an "all" state (default) and passes N series to `MeasurementChart`. The timeline's measurement title moves to a small pure function without the 3-value cap.

**Tech Stack:** React Native (Expo), react-native-paper, victory-native 42 (`CartesianChart`/`Line`/`Scatter`), vitest (pure logic, `apps/mobile/test/*.test.ts`), i18n in `src/i18n/pl.json`.

**Spec:** `docs/superpowers/specs/2026-12-08-measurements-all-in-one-design.md`

## Global Constraints

- All user-visible text goes in `src/i18n/pl.json` (eslint `i18next` rule enforces it). New label: `charts.measurementsAll` = "Wszystkie".
- All values are cm; shared y axis, formatted with existing `formatCm` / `formatDecimal`.
- Neutral voice; no new copy beyond "Wszystkie".
- Run from `apps/mobile`: `pnpm test` (vitest + jest), `pnpm typecheck`; from repo root `pnpm lint`.

## Review Focus

- One type only has data in range: "all" shows a single line, no crash.
- A type with a single point in range: dot only, no line error.
- Two types measured at different times: lines skip the gaps, not drop to zero.
- Many types (more than the palette length): colours cycle, chips still distinguishable by name.
- Selected type disappears (archived / no data in the new range): falls back to "all".
- Session with 6+ measurements: every value in the timeline title.

---

### Task 1: Multi-type series builder

**Files:**
- Modify: `apps/mobile/src/features/charts/chart-data.ts` (add after `buildMeasurementSeries`)
- Test: `apps/mobile/test/chart-data.test.ts`

**Interfaces:**
- Produces: `buildMeasurementRows(entries: {typeId: string; measuredAt: number; valueCm: number}[], typeIds: string[], from: number | null, to: number): Record<string, number | null>[]` — one row per distinct `measuredAt` in `[from, to]` (only for the given `typeIds`), oldest first, shape `{ t: measuredAt, [typeId]: valueCm | null }` (`null` for a type with no entry at that time).

- [ ] **Step 1: Write failing tests** in `chart-data.test.ts`, `describe('buildMeasurementRows')`:
  - `merges two types measured at different times`: waist at d1=90, d3=89; hip at d2=100 → rows `[{t:d1,waist:90,hip:null},{t:d2,waist:null,hip:100},{t:d3,waist:89,hip:null}]`.
  - `shares a row when measured at the same time`: both at d1 → one row with both values.
  - `respects range and requested types`: entry before `from`, entry after `to`, and a type not in `typeIds` are all absent.
  - `returns [] when nothing matches`.
- [ ] **Step 2: Run** `pnpm exec vitest run test/chart-data.test.ts` — expect FAIL (not exported).
- [ ] **Step 3: Implement `buildMeasurementRows`** with the signature above: group by `measuredAt` in a `Map`, fill `null` for missing types, sort by `t`.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `feat(mobile): merge measurement types into chart rows`.

### Task 2: Timeline shows every measurement value

**Files:**
- Create: `apps/mobile/src/features/timeline/measurement-title.ts`
- Modify: `apps/mobile/src/features/timeline/TimelineScreen.tsx` (the `default:` branch of `useRowText`, ~lines 145-158; remove `MAX_SHOWN_VALUES` at line 52)
- Modify: `apps/mobile/src/i18n/pl.json` (remove `timeline.item.moreValues`, line 279)
- Test: `apps/mobile/test/measurement-title.test.ts`

**Interfaces:**
- Produces: `measurementTitle(values: {typeId: string; valueCm: number}[], label: (typeId: string, valueCm: number) => string): string` — all labels joined with `' · '`, no cap.

- [ ] **Step 1: Write failing tests**: `joins every value with ' · '` (6 values → 6 labels, none dropped, no "+"); `returns the single label for one value`; `returns '' for none`.
- [ ] **Step 2: Run** `pnpm exec vitest run test/measurement-title.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `measurementTitle` in the new file, then use it in `TimelineScreen.tsx`, passing a `label` that builds `t('timeline.item.measurementValue', { name: names.get(typeId) ?? t('timeline.item.measurementUnknown'), value: formatCm(valueCm) })`. The title `Text` has no `numberOfLines`, so it already wraps. Delete `MAX_SHOWN_VALUES` and the `moreValues` key.
- [ ] **Step 4: Run** `pnpm test && pnpm typecheck` — expect PASS (`i18n.test.ts` guards unused/missing keys).
- [ ] **Step 5: Commit** `fix(mobile): show every measurement value in the timeline`.

### Task 3: "Wszystkie" chip and multi-line chart

**Files:**
- Create: `apps/mobile/src/features/charts/series-colors.ts` — `seriesColor(theme: AppTheme, index: number): string`, cycling a fixed list: `theme.colors.primary`, `tertiary`, `secondary`, `error`, plus four fixed distinct hexes (builder's call; must be readable on `elevation.level2` in light and dark).
- Modify: `apps/mobile/src/features/charts/MeasurementChart.tsx`
- Modify: `apps/mobile/src/features/charts/ChartSections.tsx` (`MeasurementsSection`, ~lines 70-130)
- Modify: `apps/mobile/src/i18n/pl.json` (add `charts.measurementsAll`: "Wszystkie"; add `charts.measurementsAllSummary` for the accessibility label, e.g. "Pomiary, {{count}} rodzajów")

**Interfaces:**
- Consumes: `buildMeasurementRows` (Task 1).
- Produces: `MeasurementChart` props change to `{ rows: Record<string, number | null>[]; series: { typeId: string; name: string; color: string }[]; from: number | null; now: number; summaryLabel: string }`. `yKeys` = series type ids; y domain from min/max across all series values (same ±1 padding as now); one `Line` + `Scatter` per series using `pts[typeId]`, with Line `connectMissingData` so gaps are bridged (check the prop name in victory-native 42 types); empty `rows` keeps the existing "no measurements in range" message.

- [ ] **Step 1: Implement** `series-colors.ts` and rework `MeasurementChart` to the props above. Keep animation, axis and font behaviour as is.
- [ ] **Step 2: In `MeasurementsSection`**, add state `picked: string | 'all'` defaulting to `'all'`. Chip row: `Wszystkie` first, then one chip per type with a colour dot (use Chip `icon` with a small coloured circle, or a leading `View`) in the type's `seriesColor` (index = position in `types`, stable across selection). `all` → rows for every type, one series each; a type → rows for that type only, one series. If the picked type is no longer in `types`, treat as `'all'`.
- [ ] **Step 3: Run** `pnpm typecheck && pnpm lint && pnpm test` — expect PASS.
- [ ] **Step 4: Check on a dev build** (`pnpm android`, seed via the dev "seed" button or enter 3+ measurement types): "Wszystkie" shows all lines; tapping a chip isolates it; tapping "Wszystkie" restores; check light and dark themes, and the timeline row for a 5-value session.
- [ ] **Step 5: Commit** `feat(mobile): show all measurement types on one chart`.

---

**Self-review:** spec coverage — all-chip default, single-type select, colour-dot legend, gap handling (Tasks 1, 3), timeline no cap (Task 2). Interface names are consistent across tasks (`buildMeasurementRows`, `measurementTitle`, `seriesColor`).
