# BMI chart card (short design)

## Intent
Show BMI over time on the Charts tab, for me and for people who share their weight with me. It is a number to glance at and a trend to follow, next to the weight chart.

## Goals
- A BMI card under the weight card: the current BMI as a number, the raw BMI as dots, the 7-day EMA trend as a line.
- Faint reference lines at 18.5, 25 and 30, and a dashed line at the BMI of the goal weight.
- It uses the same range buttons as the other charts.
- It works for a shared person without any new sharing rule, because sharing weight already includes height.

## Non-goals and anti-goals
- No new table, sync field or server change. BMI is computed on the phone.
- No words like "underweight" or "obese". The reference lines are neutral and unlabelled.
- No height history: BMI uses today's height for the whole range.
- Don't change `WeightChart`. The weight chart stays as it is.

## Approaches
- **A. A separate `BmiChart` that reuses the weight data (chosen).** Small, tested pure function plus a new chart. Costs some duplicated axis and Skia code.
- **B. Generalise `WeightChart` to draw either series.** Less duplication, but it would add switches for dose ticks, the goal line and kg formatting to the chart the owner relies on most. Rejected.

## Design
- `chart-data.ts`: `bmiPoints(weights: Point[], heightCm: number): Point[]` returns `v = kg / (heightCm / 100)²`. `bmiOf(kg, heightCm)` is the single formula. Both are unit tested (known values, empty input).
- `BmiChart.tsx`: props `weights` (as BMI points), `goalBmi`, `from`, `now`. It follows `WeightChart`: dots, `emaTrend` line, `CartesianChart`, the same motion and theme, and the reference lines drawn like the goal line. The y-domain covers the data and the goal, padded.
- `ChartSections.tsx` or `ChartsScreen.tsx`: a BMI card under the weight card. `ChartsContent` also selects `heightCm` from the profile query. The card is hidden when there are no weights or no height. If no weights fall in the range, it shows the same "no weights in range" text.
- Current BMI is the latest weight's BMI, shown as a large number in the card header, with one decimal.
- Formatting: Polish decimal comma through `formatDecimal(v, 1)`. New strings go in the i18n files: `charts.bmiTitle`, `charts.bmiSummary`, `charts.bmiGoal`.
- Accessibility: the chart has a label like the weight chart's (count of points, current BMI, goal BMI).

## Constraints
- Charts use victory-native and Skia, so the chart can't be tested in jest. Only the pure functions get unit tests; the chart is checked on a device or with the dev seed (`seedWeights`).

## Left to the builder
- Exact y-axis padding and tick count, and card spacing.
- Whether the reference lines need a legend. The default is none.
