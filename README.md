# BAKLAVA UNITED FC

**Bir Takım. Yedi Seçim. Tek Şampiyon.**

Baklava United FC is a private-league fantasy football mobile app for a fixed group of friends, built with React Native + Expo Router + TypeScript and Supabase (Postgres, Auth, Edge Functions, pg_cron). The entire user interface is Turkish. Every ranking, lock, calculation and permission is enforced in the database, not in the mobile client.

The app is **not published on Google Play or the App Store**. It is distributed directly: a static landing page (`landing/`) presents the league and gives the Android (APK) and iPhone (TestFlight/iOS) download links.

## What is included

- Code-only login with one persistent 10-character login code per player (26 players and the admin's linked player). Codes live in `public.login_codes`, are visible and copyable in the admin Users screen, and are exchanged for a Supabase session by the `code-login` Edge Function. The session stays on the device, so the code is not asked again. Each account is linked 1:1 to a real player profile.
- 7-player squads with 1 captain (1.5x multiplier) built directly from the active 26-player list; users do not wait for official squads to be announced. Any mix of positions is allowed; positions are visual only.
- Matches are played on Friday evening between **21:00 and 22:00 Europe/Helsinki** (enforced by the match admin RPC and form).
- Roster deadline every **Thursday 15:00:00 Europe/Helsinki**, calculated on the server and mirrored in the client. Users must approve their 7-player squad by then. Incomplete squads score 0; there is no auto-fill. Admin can reopen the window only with a written reason, and every reopen is audited.
- Hidden rival squads and snapshots until lock; revealed teams after lock (complete, locked snapshots only).
- Weekly official squads and scores: the admin assigns every player to Team A or Team B and enters the match score from the Resmi Kadrolar screen. Official squads are not a prerequisite for fantasy squad building; they are the results archive. Active members see the official lineups and score in the Resmi Kadrolar section even before approval; goals, assists and fantasy points stay hidden until the match is approved. Re-saving keeps goals/assists for players who stay on the same side when they still fit the score, and every save is audited.
- Squad builder: picks are saved automatically after a short pause and backed up on the device, so closing the app does not lose a draft. The home card shows the saved squad on a pitch with player photos, captain star, points after approval and one-tap captain change before the deadline. Suggested players and one-tap completion use season and last-3-match form.
- Revealed squads: after the deadline, two managers can be compared on a tabbed pitch; shared players are marked in green.
- Deadline reminders: automatic notifications fire 24 hours and 1 hour before the roster deadline. Admins can send one announcement to all active members at once, with quick templates.
- Admin match and player-stat entry, approval, immutable versioned snapshots, automatic scoring, recalculation with retained history, shared-rank leaderboards, weekly awards.
- Turkish in-app notifications and Expo push delivery (queued in the database and sent by a service-role-only Edge Function).
- Permanent in-app account deletion with the player's 10-character login code + typed confirmation (`HESABIMI SIL`), available to managers, admins and deactivated accounts. Deletion also invalidates that login code.
- Static Turkish landing page (`landing/`) with league introduction, features, scoring rules, FAQ and direct download buttons powered by `landing/config.js`.
- 14-module admin panel: dashboard, users/login codes, players, matches, official lineups, stats entry, approval, fantasy squads, scoring, weekly leaderboard, seasons, notifications, audit log, settings.
- Programmatic SVG brand assets and a reusable crest component.

### Scoring rule (single source of truth: `calculate_fantasy_points`)

```
winner (only when played)  +4
goal                        +3
assist                      +2
base   = bonus + 3 * goals + 2 * assists
final  = base * 1.5 for captain, otherwise base
```

Draws give no win bonus; non-participants and cancelled matches score 0; equal totals share the same competition rank.

## Tech stack

- Expo SDK 58.1.5, React Native 0.88, React 19, Expo Router 58, TypeScript 6
- Supabase Postgres 17, Auth, Row Level Security, `SECURITY DEFINER` RPCs, Storage-ready player photo URLs, Edge Functions (Deno), pg_cron, pg_net, Vault
- date-fns / date-fns-tz for the Helsinki wall-clock deadline mirror
- Vitest for unit and real-database acceptance tests, `pg` for direct SQL verification, `tsx` for helper scripts, `sharp` for brand asset generation

## Repository map

```
app/                    Expo Router screens
  (auth)/               welcome, code login, deactivated
  (tabs)/               home, my team, standings, match center, more
  admin/                14 admin screens + admin layout guard
  oyuncular/            player list and player detail
  ...                   awards, squads, official lineups, notifications, profile, help, score breakdown
components/             UI primitives, Crest, InAppBanner, Countdown, AccountDeletionCard, etc.
landing/                Static landing page: index.html, styles.css, app.js, config.js, assets/ and downloads/
context/                AuthContext, NotificationContext
lib/                    Supabase client, types, scoring mirror, date helpers, theme
hooks/                  useQuery
supabase/
  migrations/           21 ordered SQL migrations (schema -> RLS -> views -> fixes -> account deletion -> official weekly lineups -> 26-player pool -> login codes -> Friday 21:00-22:00 match window -> login-code account deletion -> drop legacy invitations -> squad autosave & 1-hour reminder -> incomplete autosave draft)
  seed.sql              baseline league, season, 26 placeholder players
  functions/send-push/  Expo Push delivery Edge Function
  functions/code-login/ Exchanges a player login code for a Supabase session token hash
  config.jsonc          local Supabase CLI configuration
scripts/                brand assets, bootstrap admin, local demo seed, landing preview server
tests/unit/             scoring and date tests
tests/db/               13 end-to-end database acceptance/security tests
```

## How the backend is protected

- Clients only `SELECT` from tables/views. All writes go through `SECURITY DEFINER` RPCs with explicit role, membership, lock and deadline checks.
- RLS hides other managers' squads, picks and snapshots before lock; managers cannot read or update locked teams; direct writes, direct stat edits and role escalation are blocked.
- `v_revealed_fantasy_teams` and `v_player_selection_stats` are gated owned views (they aggregate across managers only for active members of the current league, only after lock, only complete locked snapshots).
- The service role key is never used by the mobile app. It is only in local/server scripts and Supabase server-side environments.
- All admin actions are written to `audit_logs`.
- `delete_my_account` is a `SECURITY DEFINER` RPC that verifies the player's login code and typed confirmation before deleting the auth account and scrubbing personal data from historical scoring JSON and audit text.
- `20261228000900`, `000010` and `000011` fix issues found by the real-database tests and live app checks: revealed view visibility, player analytics visibility, exact decimal points in the weekly notification, and `get_home_dashboard` type/record errors. `20261228001200` adds permanent account deletion. `20261228001300` adds the official weekly lineups: `admin_save_official_lineup` (admin only, lock-gated, audited) and `get_official_week_squads` (active members only, publishes lineups and score before approval without goals/assists). `20261229000100` and `20261229000200` raise the player pool to 26 players; `20261229000300` adds `login_codes`, per-player code generation and `admin_generate_login_codes`. The `code-login` Edge Function validates the code on the server and returns a one-time session token hash; the service role key never reaches the client. `20261229000400` restricts match kickoff to Friday 21:00-22:00 Helsinki time. `20261229000500` switches account deletion verification from password to the player's login code and deletes that code on account deletion. `20261229000600` drops the legacy `invitations` table and its RPCs (`redeem_invitation`, `admin_create_invitation`, `admin_revoke_invitation`, `_generate_invitation_code`) and removes invitation references from account deletion and admin bootstrap. `20261229000700` adds `autosave_fantasy_team`, `set_fantasy_captain` and the 1-hour deadline reminder. `20261229000800` makes autosave store an incomplete squad as a draft instead of keeping it marked as submitted.

## Prerequisites

- Node.js 20+ and npm
- Docker Desktop for local Supabase
- Supabase CLI via `npx --yes supabase@3.8.0` (pinned in `package.json` scripts)
- For device builds: an Expo account and EAS CLI (`npx --yes eas-cli`) for the Android APK; an Apple Developer account for TestFlight/Ad Hoc iPhone distribution (no App Store listing required); or Expo Go on a device for local development
- For local native runs: Android Studio / Xcode, or Expo Go on a device

## Quick start (local)

```bash
npm install
cp .env.example .env        # then fill values below
npm run db:start            # starts local Supabase (without studio/mailpit/edge-runtime)
npm run db:reset            # applies all migrations + supabase/seed.sql
npm run seed:local          # creates local demo admin/managers, renames players, demo match and squads
npm start                   # or: npm run android / npm run ios / npm run web
```

Local `.env` values come from `npx --yes supabase@3.8.0 status`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
EXPO_PUBLIC_SUPABASE_ANON_KEY=<local anon key>
SUPABASE_SERVICE_ROLE_KEY=<local service_role key>
SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

Only `EXPO_PUBLIC_*` values are bundled into the app. **Never** put `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_DB_URL` in an `EXPO_PUBLIC_*` variable.

`npm run seed:local` is for local development only and creates demo auth users directly (password `Baklava!2026`): `admin@baklava.test` and `manager1@baklava.test` ... `manager4@baklava.test`. The app no longer has an email/password login screen; these demo users are backend fixtures. To sign in locally, use a player's login code from `public.login_codes` (also visible in the admin Users screen). The seed creates balanced demo squads (1 GK, 3 DEF, 2 MID, 1 FWD) and a demo match for the next Friday.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase lifecycle; `db:reset` re-applies migrations and seed |
| `npm run seed:local` | Local-only demo data and accounts |
| `npm run bootstrap:admin` | Create the first hosted administrator (service-role only) |
| `npm run landing` | Serve `landing/` locally at `http://127.0.0.1:8082` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:unit` | Scoring and date unit tests |
| `npm run test:db` | Real-database acceptance and security tests against local Supabase |
| `npm run test:all` | Unit + database tests |
| `npm run functions:deploy` | Deploy `send-push` Edge Function (hosted project linked) |
| `npx --yes supabase@3.8.0 functions deploy code-login --no-verify-jwt` | Deploy the code-login Edge Function (hosted project linked) |
| `npm run build:preview:android` / `:ios` | EAS internal preview build |
| `npm run build:production:android` / `:ios` | EAS production build (Android AAB / iOS release) |
| `npm run assets` | Regenerate icons/splash/favicon from `scripts/brand-assets.mjs` |

## Tests

```bash
npm run typecheck
npm run test:unit   # tests/unit
npm run test:db     # requires local Supabase running + db reset applied
```

`tests/unit` covers scoring arithmetic, captain multiplier, draws, cancelled/non-participant cases, shared ranking and the Thursday 15:00 Europe/Helsinki deadline across DST boundaries.

`tests/db` runs real SQL against local Supabase with temporary auth users (admin + 3 managers + account-deletion fixtures) and cleans up after itself. It covers:
- anon access denied; unauthorized direct writes and RPC attempts blocked
- role management and audit log; last admin cannot be demoted
- match creation, squad validation, duplicate picks across managers allowed, pre-lock privacy
- lock, immutable snapshots, simultaneous reveal, locked-team protection
- admin reopen with reason, audit entry and second snapshot version
- stat validation, approval, scoring, captain multiplier, standings, awards, notifications
- idempotent recalculation; changed source data publishes a new version and keeps the old one
- draw (no win bonus), shared ranks, cumulative season totals and player selection analytics
- account deletion: linked users delete with their login code + confirmation; a wrong code/phrase is rejected and profiles without a login code cannot delete; the sole admin must promote another admin while other active members exist; a manager deletion removes auth/profile/membership/teams/picks/snapshots/scores/notifications/push tokens/avatar metadata, invalidates the login code, scrubs name and email from scoring history and audit logs, and removes the manager from leaderboards/revealed squads

## Account deletion

Users delete their account inside the app at **Profilim -> Hesabımı Sil**; deactivated accounts see the same form on the deactivated screen. The form requires the player's persistent 10-character login code (from `public.login_codes`; the admin can share it from **Kullanıcılar → Kodlar**; lowercase and spaces are normalized) and the typed phrase `HESABIMI SIL` (Turkish lowercase and `SİL` input are normalized).

The flow is split into a preflight and the final deletion:

- `verify_account_deletion` checks the login code, typed confirmation and last-admin rule without changing data. The app calls it before touching avatar files, so a wrong code or refused deletion leaves the account and avatar untouched.
- After preflight succeeds, the app removes the user's avatar files through the Storage API, then calls `delete_my_account` (which validates again). The RPC removes avatar object records as a safety net.
- `delete_my_account` deletes the auth user, which cascades the profile (name, email, avatar URL, player link), league membership, fantasy teams, picks, snapshots, player scores, notifications, push tokens and auth sessions/identities. It also deletes the linked `login_codes` row so the same code cannot recreate the account; the admin can generate a new code with `admin_generate_login_codes` if needed.
- It removes the user's entries from every published/superseded calculation (`team_totals` and the `breakdown.teams` list) and deletes manager-specific weekly awards so no name or pick history remains. This edits historical versions in place for privacy; `source_hash` is left unchanged so a future recalculation publishes a fresh clean version.
- It deletes audit log entries tied to the user (own actions, profile-target entries, entries containing their user id, current email/name or previous display names used in self-service actions) and adds a generic `account.deleted` audit entry with a null actor.
- It keeps the real football player profile, player performance statistics and other members' records intact.
- It blocks the sole admin only while other active members exist; the admin must promote another admin first (if the admin is the only active member, deletion is allowed).
- `AuthContext.signOut` clears the cached profile (`baklava:profile:<id>`), the query cache (`baklava:cache:v1:*`) and push token from device storage, and forces a local Supabase sign-out if the server call fails after deletion.

The operation is irreversible. League members should be told about this deletion path, the data removed and the limited league records that remain (a generic deletion audit entry, football player statistics and other members' results).

## Deploying to hosted Supabase

1. Create a Supabase project (Postgres 17). Copy the Project URL and the publishable/anon key into the build environment and `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. Put the hosted **service role** key and database connection string in your local `.env` only (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`). Do not commit `.env`.
3. Link and push the database:

```bash
npx --yes supabase@3.8.0 login
npx --yes supabase@3.8.0 link --project-ref <PROJECT_REF>
npx --yes supabase@3.8.0 db push
```

`db push` applies all migrations and seeds the baseline league/season/26 placeholder players. The hosted database needs the `pg_cron`, `pg_net` and `vault` extensions; the migration enables them and degrades safely with a notice if unavailable.

4. Deploy both Edge Functions. `send-push` checks for the service role key itself; disable the gateway JWT check so pg_net's service-role call works with either key format. `code-login` also runs with `--no-verify-jwt` because users call it before they have a session:

```bash
npx --yes supabase@3.8.0 functions deploy send-push --no-verify-jwt
npx --yes supabase@3.8.0 functions deploy code-login --no-verify-jwt
```

5. Add Vault secrets used by `_dispatch_push_notifications()` (run once in the SQL editor):

```sql
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
select vault.create_secret('<SERVICE_ROLE_KEY>', 'service_role_key');
```

The migration schedules two pg_cron jobs (every minute):
- `baklava-roster-deadlines` -> `public.process_roster_deadlines()` (locks due rosters, marks incomplete squads)
- `baklava-push-dispatch` -> `public._dispatch_push_notifications()` (POSTs to `/functions/v1/send-push`)

Until the Vault secrets exist, push dispatch is skipped safely. Edge Functions receive `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the project environment automatically.

6. Create the first administrator (hosted service-role only; refuses if an active admin already exists):

```bash
npm run bootstrap:admin -- admin@example.com "StrongPassword123!" "Ad Soyad"
```

or set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` in `.env`. The admin can then rename the 26 placeholder players with real names, create matches, view and copy every player's login code in **Kullanıcılar → Kodlar**, generate missing codes, and enter/approve stats. Sign in with the admin player's login code from that list.

7. Verify the cron jobs and a real push on a physical device. Local Supabase in this project intentionally excludes `edge-runtime`, so `send-push` and `code-login` cannot be fully exercised locally; test both on the hosted project.

### Authentication notes

- The app uses code-only login. Each player has one persistent 10-character code in `public.login_codes`; the admin sees and copies all codes in **Kullanıcılar → Kodlar**. `admin_generate_login_codes` creates any missing codes, and new players automatically get a code from a database trigger.
- On first login with a code, the `code-login` Edge Function (service role, server-side only) finds the player, creates the auth user/profile/league membership when needed, and returns a one-time magic-link token hash. The client verifies it with `verifyOtp` and keeps the Supabase session in AsyncStorage, so the code is not asked again on that device.
- Deploy `code-login` with `--no-verify-jwt`: callers have no Supabase session yet, and the function validates the code itself. It never returns the service role key.
- Legacy email/password registration, password reset and invitation screens were removed from the app. The legacy `invitations` table and invitation RPCs were also dropped from the database; no invitation objects remain.
- The mobile app never uses the service role key.
- If you use Supabase's new publishable key format, use it for `EXPO_PUBLIC_SUPABASE_ANON_KEY`; keep the legacy service role secret only in server environments and Vault.

## Direct downloads and landing page

The app is not submitted to Google Play or the App Store. The landing page is the single download hub:

- **Android:** build an installable APK with the EAS `preview` profile, upload it to `landing/downloads/` (or any file host) and set its URL in `landing/config.js`.
- **iPhone:** distribute through TestFlight or an Ad Hoc/internal EAS link (an Apple Developer account is required; no App Store listing is needed) and set that URL in `landing/config.js`. Expo Go can be used for local testing.
- **Web (optional):** export the Expo web build and set `webUrl` if you want a browser fallback link on the landing page.

### Landing page

Files live in `landing/`:

```
landing/
  index.html      Turkish landing page (hero, how it works, features, scoring, downloads, FAQ)
  styles.css      Responsive green/gold brand styling (no external fonts or frameworks)
  app.js          Connects download buttons to config, mobile menu, reveal animations
  config.js       Download URLs: androidUrl, iosUrl, webUrl
  assets/         App icon and favicon
  downloads/      Place the APK here (or use an external URL)
```

1. Edit `landing/config.js`. Empty links show a disabled “Bağlantı hazırlanıyor” state; a filled link activates the button and opens in a new tab.
2. Preview locally:

```bash
npm run landing    # http://127.0.0.1:8082
```

3. Deploy the contents of `landing/` to any static host (Cloudflare Pages, Netlify, Vercel, GitHub Pages, a VPS, or Freebuff Sites). No server-side code or database is needed.
4. Before sharing the link, test the Android APK download and the iPhone link on real devices.

Example `landing/config.js`:

```js
window.BAKLAVA_CONFIG = {
  androidUrl: 'downloads/baklava-united.apk',
  iosUrl: 'https://testflight.apple.com/join/XXXXXXXX',
  webUrl: '',
};
```

### One-time EAS setup

```bash
npx --yes eas-cli login
npx --yes eas-cli init          # links the project and writes extra.eas.projectId into app.json
```

The project already defines:
- iOS bundle identifier `com.baklavaunited.fc`
- Android package `com.baklavaunited.fc`
- `eas.json` profiles: `development`, `preview` (internal APK / iOS internal distribution) and `production` (Android AAB / iOS release)

Set build-time public environment variables in EAS (Project Settings -> Environment Variables, or `eas env:create`), for each build profile:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

Do **not** add `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_DB_URL` to EAS/mobile builds. `EXPO_PUBLIC_*` values are inlined into the JS bundle. If you prefer local `.env` inlining during EAS builds, keep `.env` out of version control and use EAS environment variables as the source of truth for cloud builds.

### Push notification credentials

The app uses `expo-notifications` and registers Expo push tokens per signed-in device (`register_push_token` RPC). For standalone builds:

- Android: upload an FCM V1 service account key in EAS credentials (`eas credentials` -> Android -> Push Notifications (FCM V1)) and add `google-services.json` to the project, then add `"android": { "googleServicesFile": "./google-services.json" }` under `expo` in `app.json` if required by your build.
- iOS: upload an APNs authentication key (`.p8`) in EAS credentials (`eas credentials` -> iOS -> Push Notifications). Enable the Push Notifications capability when EAS prompts; `UIBackgroundModes: remote-notification` is already set in `app.json`.
- Physical devices are required for push tokens; simulators/emulators do not receive remote push notifications.

### Build commands

```bash
# Android APK for direct download
npm run build:preview:android

# iPhone internal/TestFlight build
npm run build:preview:ios

# release builds (if needed later)
npm run build:production:android
npm run build:production:ios
```

### Signing

- **Android:** let EAS manage the upload keystore (`eas credentials` -> Android -> Keystore). Keep the keystore and `google-services.json` backed up. The `preview` profile builds an installable APK; upload that file to `landing/downloads/` or another file host and use its URL as `androidUrl`. Because the APK is installed outside a store, Android will ask the user to allow installation from the browser or file manager.
- **iOS:** EAS can manage the distribution certificate and provisioning profile. For TestFlight, use an Apple Developer account and App Store Connect (TestFlight only, no App Store release); for Ad Hoc/internal distribution, register device UDIDs and use the internal EAS link. Set the resulting URL as `iosUrl`. The bundle ID is `com.baklavaunited.fc`.
- **Versioning:** `app.json` currently has `version: 1.0.0` and `eas.json` has `appVersionSource: local`, `autoIncrement: true` for production. Bump `expo.version` and let EAS increment Android `versionCode` / iOS `buildNumber` for each new download build.
- **Encryption:** `ITSAppUsesNonExemptEncryption: false` is set; update it if you add custom encryption.

### Direct distribution checklist

- [x] In-app permanent account deletion path: implemented in `Profilim -> Hesabımı Sil` and on the deactivated screen using `AccountDeletionCard` + `verify_account_deletion` / `delete_my_account` RPCs. Requires the player's login code + typed confirmation; validates before touching the avatar, clears profile, teams, scores, notifications, push tokens, avatar objects, device profile cache and query cache, invalidates the login code and removes name/email/old-name audit history. Local DB tests verify the RPCs and data scrubbing.
- [x] Static Turkish landing page (`landing/`) with responsive layout, app preview mockup, features, scoring rules, FAQ and direct download cards.
- [ ] Set real `androidUrl` and `iosUrl` in `landing/config.js` after the first APK and iPhone builds exist.
- [ ] Host the landing page on a public domain or static host and confirm the page and both download links open on real phones.
- [ ] Hosted Supabase project, migrations applied, Edge Function deployed, Vault secrets set, cron jobs verified
- [ ] Hosted first admin bootstrapped, 26 real players renamed, login codes generated and shared, real deadline tested
- [ ] Real-device push test (lock reminder, result, award, admin announcement)
- [ ] In-app `Yardım ve Kurallar` reflects final league rules and contact address
- [ ] Hosted smoke test of account deletion with a throwaway account: confirm sign-in fails afterwards, avatar files are gone from Storage, no name/email remains in leaderboards/awards/audit text, and the remaining leaderboard ranks are correct.
- [ ] Verify the deletion form on native Android and iOS builds for manager, deactivated and sole-admin accounts, and confirm no profile/query cache remains in device storage after deletion.
- [ ] Android APK installs cleanly on a real device (allow unknown sources) and iPhone link opens TestFlight/internal distribution correctly.

## Production checklist

1. `npm run typecheck`, `npm run test:unit`, `npm run test:db` all pass.
2. Hosted `db push` succeeds; verify `select * from cron.job where jobname like 'baklava-%';`.
3. Deploy `send-push` and `code-login` with `--no-verify-jwt`; set Vault `project_url` and `service_role_key`.
4. Run `bootstrap:admin` once; confirm only one active admin.
5. Sign in with a player login code; in the admin panel rename the 26 players, verify season dates, review/share login codes in **Kullanıcılar → Kodlar**, create the first match, and confirm the Thursday 15:00 Europe/Helsinki deadline text and countdown.
6. Confirm a completed match: stats -> approval -> published calculation -> weekly/season leaderboard -> awards -> notifications.
7. Test recalculation and admin reopen (with reason) on a staging match; confirm audit entries and version history.
8. Test account deletion with a disposable manager account on the hosted project; verify the auth user, avatar objects and personal data are removed and leaderboards recalculate.
9. Build the Android APK and iPhone internal/TestFlight build with EAS using the hosted Supabase URL/anon key; run real-device smoke tests.
10. Put the APK in `landing/downloads/` (or your file host), set `androidUrl` and `iosUrl` in `landing/config.js`, deploy `landing/`, and test both download buttons on real phones.
11. Keep backups of the Supabase project, Android keystore, FCM/APNs credentials and `.env` secrets outside the repository.

## Known limitations / not verified in this workspace

- Hosted database migrations, Edge Functions, real push delivery, app signing and device builds must be verified against the hosted project and a physical device when the project is deployed.
- Local Supabase excludes `edge-runtime`, `mailpit`, `studio` and other excluded services; `send-push` and `code-login` must be verified against a hosted project.
- Local demo accounts/password are development-only and must never be created in production; the app signs in with player login codes.
- Tests cover the database rules and scoring core; native device UI requires a physical/simulator device or EAS build, and was not visually verified in this workspace beyond a local web preview of the main, admin and profile screens.
- The account deletion RPC and data scrubbing are covered by local database tests; hosted Storage cleanup relies on the app removing avatar files through the Storage API plus the RPC's object-record safety net, which must be smoke-tested on the hosted project.
- Avatar cleanup is split between the Storage API and the RPC safety net: preflight runs first, but a network failure between successful preflight/storage removal and the final deletion RPC could leave the active account without its avatar; a Storage API failure after deletion could leave an orphaned physical file even though object metadata is removed. A hosted smoke test is required, and a single server-side deletion function would remove this residual window.
- The sole admin cannot delete their account while other active members exist; the in-app copy tells them to promote another admin first. This is documented but adds friction for that one account state.
