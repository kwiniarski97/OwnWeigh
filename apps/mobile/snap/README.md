# Visual snapshots

Screenshots of the app on a headless Android emulator (`ow-snap`, `emulator-5560`). The data comes from a
fixed fixture, the clock is set to Mon 15 June 2026 10:00 (Warsaw), and each run is compared pixel by pixel with
the committed baselines in `baselines/`. This catches layout breaks, such as text that wraps or overlaps at
a large font size, without needing a phone.

## Commands (from the repo root)

| Command            | What it does                                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm snap:setup`  | One-time setup: installs Maestro, the system image and the AVD into `snap/.tools/`                                                                                      |
| `pnpm snap`        | Full run: builds the APK if the app changed, starts the emulator and a throwaway server stack, loads the fixture, signs in, runs every flow in each pass, then compares |
| `pnpm snap <flow>` | Runs one flow (for example `pnpm snap today`) in the `font-1.0` and `font-1.3` passes                                                                                   |
| `pnpm snap:update` | Accepts the last run's shots (and their masks) as the new baselines                                                                                                     |
| `pnpm snap:down`   | Stops the snapshot emulator and stack, which frees ports 8080 and 3000                                                                                                  |

Stop your own dev stack first (`docker compose -f docker-compose.dev.yml down`). The snapshot stack runs on the same ports and won't stop yours for you.

The snapshot emulator and stack **stay up after a run**, so the next single-flow run is fast. Run
`pnpm snap:down` before you start your own dev stack again. Otherwise the ports are taken, and a dev app reaching
localhost:8080 or :3000 (`adb reverse`) would talk to the snapshot server and its fixture user.

A single-flow run is **warm** when the emulator is booted, the `ow-snap` stack is the one from the last
run, the installed APK matches the code, and the app opens on Today. A warm run skips the build, the stack,
the fixture and the sign-in, and takes 1 to 4.5 minutes, depending on the flow. A full run takes about
15 minutes, plus about 3 minutes when the APK has to be rebuilt. If any check fails, the runner prints
`warm state not usable (…)` and starts fresh.

## Passes

- `font-1.0` and `font-1.3`: the system font scale. Window animations are off. The transition and animator
  scales stay at 1, because with them at 0 the app turns on reduce motion, which it reads asynchronously, and a
  card mounting first could keep a blank first frame (see `emulator_prepare` in `lib/emulator.sh`). Shots are
  taken after `_settle.yaml` waits for animations to end.
- `anim`: font 1.0 with animations on, for the flows in `SNAP_ANIM_FLOWS` only. These shots catch
  animations part-way, so they are **look-only**: they show up in the report but never fail a run.

## Reading the result

- `out/summary.txt`: one line per shot (`same`, `changed`, `new` or `missing`). The exit code is 1 if any shot that isn't look-only changed or is missing.
- `out/report.html`: the baseline, the current shot and the diff, side by side.

## Moving parts (masks)

Some parts never stop moving or change on their own: the rotating badge on the shot card, the wavy progress
bar, the sync chip, and the dev owner id on Serwer i konto. They carry a `testID` listed in `SNAP_LIVE_IDS`
(`lib/env.sh`). An id written as `<id>+below` masks everything from that view down to the bottom of the
screen. Use it for a part whose height changes, because that moves everything under it. Their bounds are written next to each shot
as `<shot>.mask.json` and are left out of the comparison (they show grey in the diff). A change _inside_
a masked area is not detected, so check those parts by eye in the report.

Shots named `<flow>-<shot>-look` are look-only in every pass, like the `anim` pass (see Adding a flow).

## Adding a flow

- Add `flows/<flow>.yaml` (files starting with `_` are helpers, not flows). Name shots `<flow>-<shot>`.
- Start with `- runFlow: _home.yaml`. Before every `takeScreenshot`, wait for the content to appear (`extendedWaitUntil`), then add `- runFlow: _settle.yaml`.
- Wait for text near the top of the screen. At font scale 1.3, lower fields can sit off screen.
- **Never save anything.** Close sheets with `back`, and undo deletions. Later flows rely on the fixture as it was loaded.
- Put back any choice the app remembers, such as a Timeline filter, before the flow ends, because the next pass starts from it.
- Compare shots only at the top of a screen or at its end (fling down with `scroll` until it stops). A list
  scrolled part-way stops a few pixels off from run to run, so name such a shot `<flow>-<shot>-look`.
  It is then look-only in every pass. Take part-way shots last, because scrolling back up doesn't land in the same place either.
- The clock is held at 10:00 while a flow runs, so a time field that defaults to "now" always shows 10:00.
- Never turn on the app lock. It sets a PIN and blocks screenshots. Check the lock screen by hand.
- Run `pnpm snap <flow>`, look at the new PNGs in `out/`, then run `pnpm snap:update`.

## Where things live

`snap/.tools/` holds Maestro, the AVD and the system image, so nothing is installed into `$HOME`. `snap/.cache/` holds the
built APK and the warm state, and `snap/out/` holds the last run. All three are git-ignored, while `baselines/` is committed.
To start over from nothing, delete `.tools/` and `.cache/`, then run `pnpm snap:setup`.
