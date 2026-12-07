# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

Built with Expo (React Native). The app follows Android conventions: Material 3 patterns, the system back gesture, Android notifications and motion. iOS may come later but drives no design decisions now.

## Stack

Decided before init (see `docs/brainstorm.md`): a pnpm monorepo, all TypeScript.

- `apps/mobile`: Expo (React Native) app. SQLite on the phone (expo-sqlite + Drizzle), Reanimated, Skia-based charts, expo-notifications for local reminders, OIDC login with PKCE.
- `apps/server`: NestJS API + SQLite (Drizzle), shipped as one Docker image.
- `packages/shared`: types, zod schemas and the sync protocol, used by both sides.

## Users

- **Primary users: the owner and their wife.** Each user configures their own medication, dose and shot schedule (whether both take medication is not confirmed; the app supports either).
- **Their job:** log weight, body measurements, shots and how they feel; get reminded on time for shots and measurements; see over time how the weight loss and the medication are going.
- **Later:** other people may use the app, on someone's self-hosted server.

## Product Purpose

A private weight-loss and GLP-1 medication tracker for Android. It records weight, measurements, shots, side effects and notes, and shows the trend on a timeline and in graphs.

It exists because existing apps (e.g. Shotsy) keep sensitive medical data with an outside company. Success: both users log everything in OwnWeigh instead of a third-party app, reminders arrive reliably, and the graphs answer "how is it going?" at a glance.

## Positioning

**You own your data.** Data goes from the phone to a server you host yourself, over HTTPS. No third-party SDKs, analytics, crash reporting or ads. Login goes through your own SSO provider (OIDC), and the server stores no passwords. You can export everything. Sharing with another person is opt-in, view-only, per category, and revocable.

## Operating Context

- Used on Android phones, often in quick moments: right after weighing in, right after a shot, or when a reminder fires.
- **Shot rhythm:** a weekly cycle is typical (e.g. Sunday 18:00), and doses step up over time. Injection sites rotate; the app suggests the next site.
- **Measurement rhythm:** every N days or weeks, on a chosen weekday and time.
- **Works offline** and syncs when it reaches the server. The server is network-agnostic (home network, VPN, reverse proxy or public domain).
- **First run:** enter the server address, then log in through the SSO provider in a browser tab.
- **Distribution:** direct APK install, no Play Store for now.

## Capabilities and Constraints

**MVP** (confirmed; full spec in `docs/superpowers/specs/2026-12-06-weight-record-design.md`, which wins on any conflict):
- Profile: height, starting weight, goal weight. Metric units (kg, cm).
- Weight entries, measurements (a default set plus custom ones), medication with dose history, a shot log with injection site.
- Check-ins: mood (1–5), side-effect tags with severity, free text.
- Reminders scheduled on the phone (shot, measurements, optional weigh-in). These must handle Android 13+ notification permission, Android 12+ exact-alarm rules, and re-scheduling after a reboot.
- A timeline of all entries, filterable by type.
- Graphs: weight with a trend line, a goal line and dose-change markers; measurements; side effects against dose; comparison with someone who shares with you.
- Export of all your own data (CSV/JSON).
- Sharing with one person at a time, by category, view-only, revocable. For now, sharing weight includes the goal, height and start weight.
- Delete my account and all my data.
- Shot schedules are fixed to the calendar (e.g. every Sunday 18:00). Overdue shots show on Today, with one follow-up reminder.

**Constraints:**
- Each user configures their own medication; the app is not tied to Ozempic.
- Shares are view-only, so a record only changes on its owner's devices.
- **Polish UI first.** All text lives in translation JSON files from day one, so other languages can be added later. Numbers and dates use Polish formatting (92,4 kg, 6 grudnia).

**Progress photos** are in: taken with the system camera or picked from the gallery, stored only on the self-hosted server, shareable as their own category.

**Not in the MVP:** groups, end-to-end encryption, Health Connect import.

## Brand Commitments

- **Name:** OwnWeigh (chosen 2026-12-07), written that way wherever people see it; lowercase `ownweigh` in ids, addresses and file names.
- **Voice: factual with a little warmth** (owner's decision). State numbers and trends plainly. A gain is just data, and side effects are recorded without judgment. **Small reactions are welcome** at real milestones (e.g. every 5 kg lost, goal reached, first month done): a short line and a brief, playful animation. No streak pressure, no guilt, no nagging, no big confetti moments.

## Evidence on Hand

- No real user data, screenshots, testimonials or brand assets yet. Do not fabricate them.
- Visual-direction mockups exist in `.superpowers/brainstorm/` (`visual-style.html`). **Direction C, "Android-native, playful" (Material 3 Expressive), was chosen**: tonal greens from a jade seed (primary `#1F6B45`, primary container `#BDEDC9`), a peach tertiary (`#FFDCC6`) for the shot, a scalloped countdown badge, a wavy progress line, a segmented person switcher, button-group quick logging, and bouncy spring motion with shape morphing. Directions A and B were rejected.

## Product Principles

1. **Privacy is the product.** Never add a feature, dependency or service that sends data anywhere except the user's own server.
2. **Logging is fast and works offline.** A weigh-in or shot entry takes seconds, with or without a connection.
3. **Neutral about the body.** Present data, not judgment. The user decides what a number means.
4. **Each person is independent.** Separate accounts, medications and schedules. Sharing is explicit and revocable.
5. **Reminders must be reliable.** A missed shot reminder is a real failure. Prefer platform-correct scheduling over cleverness.
