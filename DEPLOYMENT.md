# Free FogGuard hackathon deployment

Use Vercel Hobby, Render Free and your existing Supabase Free project. This procedure is for a future approved release. No hosted schema, account settings or data were changed by preparing the repository. No card, persistent disk, paid add-on, AWS resource or paid railway subscription is required for the timetable and manual demo. Confirm each dashboard still shows Free or Hobby and decline any trial, paid upgrade or charge.

## Free-tier limits and demo preparation

- [Render Free](https://render.com/docs/free) sleeps after 15 minutes without inbound traffic. Waking takes about a minute. Start the app and open /health a couple of minutes before judging. Wait for JSON, then open the planner. The production client allows 90 seconds. If a cold request fails, wait for health and retry. Check My Journeys before repeating a save. Do not use keep-alive bots. The 750 monthly free instance hours are shared across the workspace. Monitor bandwidth, builds and external traffic. Avoid paid overages by keeping billing disabled or setting the applicable spend limit to zero. Exhaustion can suspend the app.
- [Vercel Hobby](https://vercel.com/docs/plans/hobby) is for eligible personal, non-commercial projects. Use a personal repository and the included vercel.app domain. Stay within usage and build limits.
- [Supabase Free](https://supabase.com/pricing) includes a 500 MB database. An inactive project may pause after one week. Check it is active before the demo. Protect a separate export of important journeys. [Default Auth email](https://supabase.com/docs/guides/auth/auth-smtp) is limited to project team addresses and currently two messages per hour. For outside addresses use a separately configured SMTP service within a free allowance or demonstrate guest mode. Never add judges to the admin team or disable confirmation to bypass delivery limits.
- No always-on worker or SNS on this path. Session alerts and refresh depend on the open app. Weather and timetable estimates do not establish live train status. Keep RAILRADAR_KEY and SECRET unset.

## 1. Prepare the source and domain

1. After approval, put the project root in a private Git repository accessible to both hosts. This workspace has no Git metadata. Include backend/india.json.gz, its license, package-lock.json, render.yaml and vercel.json. Exclude .env files except .env.example, SQLite files, credentials, build outputs and dependencies. Review the source and data distribution rights before publishing.
2. Choose one canonical frontend origin, for example `https://your-project.vercel.app`. Use your own actual domain everywhere below. If Vercel assigns a different production domain, update Render and Supabase to that exact origin before opening registration. Do not use wildcard preview domains.
3. Use one Supabase project for both hosts. Copy the project URL and **publishable** key from the project settings. The Render adapter requires an HTTPS project URL ending in .supabase.co and an sb_publishable_ key. No service-role key is needed.

## 2. Require verified email in Supabase

1. Under Authentication → Providers → Email (or Sign In / Providers), enable Email and **Confirm email**. Allow new user signups. Review existing accounts created during automatic confirmation before trusting their email ownership. Enabling confirmation does not establish past inbox ownership.
2. Under Authentication → URL Configuration set Site URL to the production origin. Allow exactly the root with trailing slash and the recovery callback, for example `https://your-project.vercel.app/` and `https://your-project.vercel.app/?flow=recovery`. Add `/?flow=oauth` on that origin only if Google OAuth is configured. Do not append a hash. Keep local URLs in a separate development project.
3. Keep `{{ .ConfirmationURL }}` in the signup and recovery email templates. Check the free email restrictions above and test a real inbox. Open the PKCE link in the same browser profile that initiated the flow.
4. With production public values in a private local environment, run `node --experimental-strip-types scripts/check-auth.mjs` using Node 22.13+ or 24. Stop if this fails. It checks server policy only. The December 19 audit found mailer_autoconfirm enabled.

## 3. Prepare the existing Supabase database

1. Back up the project and verify you are in the same Supabase project used by local Auth. Open SQL Editor → New query. Run [supabase/storage.sql](supabase/storage.sql) once as project administrator. It creates a dedicated login without an initial password, a private schema, a row-level security policy and a foreign key to auth.users. Do not expose the fogguard schema through the Data API. Stop on an existing role or schema conflict.
2. Set the new login password. With the official PostgreSQL client, copy the **Session pooler** host and project reference from Supabase → Connect. Run the following locally, replacing the values in angle brackets. Enter your existing database administrator password when prompted. At the psql prompt set a fresh, unique password generated in a password manager for fogguard_runtime. Store it privately. Never give Render the administrator password.

```sh
psql "host=<pooler-host> port=5432 user=postgres.<project-ref> dbname=postgres sslmode=verify-full sslrootcert=backend/supabase-ca.crt" -W
```

```text
\password fogguard_runtime
\q
```

Use a current psql client with system certificate support. If the administrative role lacks permission to change the password, resolve role ownership in Supabase before continuing. Do not grant bypassrls or use a privileged application login.

3. In Connect → [Transaction pooler](https://supabase.com/docs/guides/database/connecting-to-postgres), copy only the hostname ending in .pooler.supabase.com. The backend supplies port 6543, database postgres and username fogguard_runtime.<project-ref> automatically. It validates TLS certificates, disables automatic prepared statements and uses a transaction-local identity derived from the verified Supabase user. No client-provided UID or service-role key is used.

## 4. Preserve existing local journeys

Before accepting new hosted writes, close local editing sessions and back up the SQLite file privately. Skip import for a new installation with no local journeys. Run these commands in zsh from the repository root. Replace example values. The first run only counts records for this project's issuer. Use the same project URL as the original login.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r backend/requirements.txt
export SUPABASE_URL=https://your-project-ref.supabase.co
export FOGGUARD_POOLER_HOST=your-actual-host.pooler.supabase.com
DB="$HOME/Library/Application Support/FogGuard/journeys.sqlite3"
python3 backend/import_journeys.py "$DB"
```

After approval and only after confirming the counts, use the dedicated runtime password.

```sh
read -rs 'FOGGUARD_DB_PASSWORD?Runtime password: '
export FOGGUARD_DB_PASSWORD
python3 backend/import_journeys.py "$DB" --apply
unset FOGGUARD_DB_PASSWORD
```

The importer reads SQLite in read-only mode, preserves IDs and versions, skips other projects and identical rows, and rolls back the entire transaction on divergent records or missing Auth users. Investigate conflicts against the backup. Never reassign by email. Keep the original until account checks pass. In SQL Editor verify counts with `select count(*) filter (where id='profile') as profiles, count(*) filter (where id like 'j#%') as journeys from fogguard.records;`. AWS data is separate.

## 5. Create the Render Free service

1. In Render select New → Blueprint, connect the repository and select the branch containing render.yaml. Review the [Blueprint settings](https://render.com/docs/blueprint-spec). Automatic code deploys are off. Review any Blueprint auto-sync setting separately.
2. Supply FRONTEND_ORIGIN as the exact HTTPS Vercel origin without a trailing slash, SUPABASE_URL as the project URL without a trailing slash, and SUPABASE_PUBLIC_KEY as the publishable key. Set FOGGUARD_POOLER_HOST to the transaction pooler hostname and FOGGUARD_DB_PASSWORD to the dedicated runtime password as a secret. The Blueprint sets FOGGUARD_STORAGE=supabase. Confirm plan Free with no disk. The temporary filesystem is never used for hosted saves. Leave RAILRADAR_KEY and SECRET absent.
3. Check the root directory is backend, Python is 3.12.12, build command is `pip install -r requirements.txt`, start command is `gunicorn --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 60 render_api:application`, and health check is /health. Apply only after authorization and a zero-cost review.
4. Copy the assigned HTTPS service origin. Run the checks below with your values. Expect 200, 204 with the exact allowed origin, 403, 401 and 200 respectively.

```sh
API=https://your-service.onrender.com
APP=https://your-project.vercel.app
curl -i "$API/health"
curl -i -X OPTIONS "$API/api/state" -H "Origin: $APP" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization,content-type'
curl -i -X OPTIONS "$API/api/state" -H 'Origin: https://untrusted.invalid'
curl -i "$API/api/state" -H 'Content-Type: application/json' -d '{}'
curl -i "$API/api/rail" -H 'Content-Type: application/json' -d '{"op":"config"}'
```

Only rail and simulate accept guest requests. CORS restricts browsers. Private operations additionally validate the bearer token through Supabase and scope records to issuer and user ID. The health endpoint checks process availability only. Verify a signed-in state request and save after setup to prove database connectivity. Configure traffic limits at the hosting edge before opening public access, especially for provider-backed requests. Do not log tokens or request bodies.

## 6. Create the Vercel Hobby project

1. Select Add New → Project, import the same repository, leave the root at the project root and choose Vite. Set Node 22.x or 24.x, install command `npm ci`, build command `npm run build`, output directory `dist`. Keep system environment variables enabled. No rewrite is needed for hash routes.
2. Add these **Production** environment variables, replacing every example value. Use the Render service origin followed by /api exactly once.

```dotenv
VITE_API_URL=https://your-service.onrender.com/api
VITE_APP_URL=https://your-project.vercel.app
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_PUBLISHABLE_KEY
VITE_GOOGLE_AUTH=false
```

3. Never set FOGGUARD_LOCAL_ACCOUNTS, a service-role key, RAILRADAR_KEY, SMTP credentials or AWS credentials in Vercel. [Vite settings on Vercel](https://vercel.com/docs/frameworks/frontend/vite) are compiled into the browser bundle. Rebuild after each variable change. Use separate staging services and origins for previews. Production-only variables intentionally leave unconfigured previews unable to build.
4. After approval, deploy from source. Do not upload a locally generated guest ZIP. Verify the real production origin matches both allowlists and VITE_APP_URL. In DevTools confirm POST requests target the HTTPS Render /api endpoint. Never paste tokens or callback URLs into issue reports.

## 7. Release checks and limits

- Register a new controlled account. Verify sign-in is blocked before confirmation. Test resend, inbox link, sign-in, reload, password recovery, logout and a protected route. Save a journey, reload, sign in from a second account and verify isolation. Check persistence across a service restart. Cancel and delete the test journey.
- Test the planner in dark mode at 375px and desktop widths. With a 40-minute scheduled interval, 5 minutes walking, 3 changing platforms, 5 buffer and no other allowances, delays (0,0), (20,0), (35,0) and (35,25) should yield +27, +7, −8 and +17. Missing or expired live information must show Unknown. Confirm alternatives are labeled scheduled.
- **Live running data is unavailable.** Leave RAILRADAR_KEY unset until authorized. To enable it, obtain licensed station search, between-station and live train access, add RAILRADAR_KEY only to Render, set LIVE_REFRESH in seconds to fit quota (default 120, minimum 60), then restart. Verify two real trains, origin dates, timestamps and delays against the provider. A true liveEnabled flag means a key is configured, not that the provider works.
- Render refreshes journeys on authenticated state requests. It has no EventBridge worker or SNS delivery. Session alerts require the app to be open. The separate AWS deployment in README provides the scheduled path. Do not promise unattended monitoring, ticket availability or delivered notifications without a live test.
- If checks fail, stop new traffic, revert to the previous compatible frontend and backend versions, keep the PostgreSQL data and original SQLite backup, and verify ownership and counts before reopening. Do not drop the schema or revert to ephemeral storage.

The shared pooler uses the [Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt). Run psql from the repository root. Refresh backend/supabase-ca.crt before CA rotation or April 26, 2031, keeping verify-full enabled.
