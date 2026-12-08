# Measurements: all-in-one chart and full timeline values

Approved 2026-12-08 (short design).

## Intent
- Charts: see every measurement type on one chart (all in cm), to see that everything is shrinking.
- Timeline: a session with several measurements is cut off after 3 values ("+N"), so you can't tell what you entered.

## Goals
- A "Wszystkie" chip, first and selected by default, draws every type with data in the range, one line per type, on a shared cm axis.
- Selecting a type's chip shows only that type, as today.
- Each chip has a dot in its line's colour (chips double as legend).
- Lines connect their own points and skip gaps (types are measured at different times).
- Timeline rows show every value of a session, wrapping onto extra lines; no cap, no "+N".

## Non-goals
- Normalising / indexing lines to change since first value.
- One value per line in the timeline.

## Approaches
- Chart: shared cm axis (picked) vs. indexed change since first value (rejected: loses real cm values).
- Timeline: wrapping title (picked) vs. one line per value (rejected: tall rows).

## Builder's calls
- Label "Wszystkie" (in `pl.json`), colours from the existing chart palette, tests for series-building and timeline row text.
