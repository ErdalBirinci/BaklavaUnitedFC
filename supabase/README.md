# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Code login

- `public.login_codes` stores one persistent 10-character login code per player. New players get a code from a database trigger; admins can generate missing codes with `admin_generate_login_codes` and see/copy all codes in the app under **Kullanıcılar → Kodlar**.
- The `code-login` Edge Function validates a code with the service role, creates or finds the linked auth user/profile/membership on first use, and returns a one-time magic-link token hash. The app verifies it with `verifyOtp`; the session persists on the device.
- Deploy it with `npx --yes supabase@3.8.0 functions deploy code-login --no-verify-jwt` because users call it before they have a session.
- The legacy `invitations` table and invitation RPCs were dropped by migration `20261229000600_drop_invitations.sql`. The app has no email/password registration, password reset or invitation screens; access is only through player login codes.
- Account deletion verifies the player's login code plus `HESABIMI SIL` and invalidates the code after deletion (`20261229000500_account_deletion_login_code.sql`).
