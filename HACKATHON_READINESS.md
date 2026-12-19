# FogGuard readiness · 19 December 2026

**PASS for local timetable planning and simulator demos. BLOCKED for a verified live passenger demo.** No AWS deployment, provider credentials or inbox were available. No paid resources were created. PASS below applies only to the named test environment. The separate release check flagged automatic email confirmation.

## Final release check

**Local hackathon demo passed. Public release is blocked.** [Render and Vercel instructions](DEPLOYMENT.md) cover the free PostgreSQL configuration, exact origins, production settings, smoke tests and rollback. No deployment was performed.

- All 77 automated checks passed across PostgreSQL (5), Python (43), frontend (18), Render (3), JWT (4) and emulated AWS (4). Browser suites passed independently. ESLint, Ruff, TypeScript, CloudFormation lint, Vite builds and ZIP integrity passed.
- Chrome verified +27 safe, +7 at risk, −8 critical, +17 recovered and Unknown on missing or expired reports. Simulated automatic updates used controlled network fixtures. A community timetable search through Hapur recommended 54308 as a scheduled alternative. Dropdown alignment passed at 375 and 1440 pixels. Layout checks included 390, 768 and 1024 pixels.
- Corrected stale alert text, departure explanations and false delay increases on unchanged or improving readings. Data loss now warns during cooldown. A projected miss is labeled as an estimate.
- Local Gunicorn returned health 200, liveEnabled false and anonymous state 401. WSGI tests checked CORS, request limits, confirmed identity, cross-account isolation, duplicate saves, cancellation and deletion with temporary SQLite and isolated identity fixtures. The hosted disk, live inbox delivery, account policy and provider access still require release checks.
- The Vercel build accepted HTTPS environment settings and refused missing or loopback endpoints and a client-side provider secret. The ordinary local ZIP is not the hosted release build.

## Earlier audit and scope

The baseline React/Vite UI, Python API, timetable, Supabase identity checks, DynamoDB/SNS worker and SQLite development service were retained. The initial 37 Python and 13 frontend tests, lint and build passed. The original blank calculator required manual setup, displayed a pre-uncertainty margin and could suppress critical escalation during cooldown. It lacked a self-contained fictional provider, explicit same-platform handling and session warnings.

### Coverage by requirement

- **Fully implemented for the guest demo** — two editable legs, overnight validation, shared interchange, dynamic transfer and safety margin, missing and stale reports, all seven scenarios, timetable filtering, explanations, session alerts, cooldown and critical escalation. Chrome exercised all seven scenarios plus manual delay changes and duplicate suppression.
- **Fully implemented locally** — English and Hindi simulator, keyboard controls, responsive layouts, manual calculator, indexed timetable, protected routes and API validation. Tests use injected provider responses or the community timetable.
- **Partially implemented** — platform timing uses estimates, historical trend uses recent readings, live recommendations recheck a shortlist on the original date, and browser notifications depend on permission. OS delivery remains unverified. Session history is ephemeral.
- **Blocked by external dependency** — licensed live running reports require RailRadar access. AWS monitoring and SNS delivery require authorized deployment and confirmed subscriptions. Live Supabase email verification requires configuration and an inbox test. Google OAuth is off.
- **Not implemented** — verified station walking maps, ticket inventory, closed-tab web push and durable reconciliation of ambiguous SNS sends. None is represented as operational.

### Changes in this pass

New modules include backend/demo.py, src/Demo.tsx, src/demo.css, src/alerts.ts, src/JourneyWarnings.tsx, scripts/check-auth.mjs and tests/test_demo.py. Updated backend/engine.py, app.py and local_accounts.py for safety margins, platform estimates, observation expiry, alternatives and escalation. Updated src/main.tsx, api.ts, planner.tsx and railway.tsx for routing, freshness and warnings. Updated tests/browser.cjs, frontend.mjs and test_flow.py, the environment example and setup guide.

## [Official Fog Mode requirements](https://www.wemakedevs.org/aws/winter)

1. **PASS locally · Enter two legs.** Chrome selected three stations, two dates and two trains through test HTTP responses. The Python planner rejected incompatible routes, invalid train IDs, dates, order and transfer times in tests/aws_local.py.
2. **PASS locally / BLOCKED live · Monitor delays.** The worker processed due journeys with injected observations. tests/test_audit.py checked running delay, actual arrival and missing or invalid data against isolated RailRadar payloads.
3. **PASS · Identify risk.** The browser exercised the shared local Python engine through Vite. Tests covered all five labels, exact high/safe thresholds, zero transfer, both delays, trend, uncertainty, IST rollover and staleness.
4. **PASS emulated / BLOCKED live · Timely alerts.** A high-risk assessment generated one SNS submission record in Moto. Cooldown, suppression and subscription checks passed. No real delivery or latency measurement.
5. **PASS locally / BLOCKED live · Next service.** Fixture tests covered exact station pair, selected departure date, no results, onward train exclusion, departed or infeasible services, spare time and departure ranking. Chrome also exercised the community schedule. Seat availability and actual operation remain unverified.
6. **PASS · Unreliable updates.** Missing and expired reports become Unknown. Tests exercised 401/403, rate limits, timeout, retry limits, malformed data and provider outage. Without a live key, timetable suggestions remain unconfirmed and the guest scenarios use isolated fictional services.
7. **PASS · Variable transfer time.** Browser and unit tests changed walking, platform and assistance minutes. Unknown platforms reduce confidence. Estimated Missed describes projected timing, not proof of passenger boarding.
8. **PASS locally / BLOCKED deployed · EventBridge.** SAM declares a configurable five-minute rule. Synthetic schedule events used the Due index, skipped cancelled records and avoided duplicate processing on immediate replay. Real cadence and backlog remain unmeasured.
9. **PASS locally / BLOCKED deployed · Lambda.** Python handlers, authorization guards, guest calculations and worker were invoked locally. Cloud runtime and IAM remain unverified.
10. **PASS emulated / BLOCKED live · DynamoDB.** Moto exercised create, replay, read, versioned edit, cancel, history deletion, cross-user denial, due-index queries, observation expiry attributes and notification records. No real table restart or TTL expiry was observed.
11. **PASS emulated / BLOCKED live · SNS.** Moto exercised subscribe, disable, publish and history. The worker refuses a topic with an unexpected additional subscriber. Moto auto-confirms email subscriptions. Real confirmation and delivery require an inbox.

## Delay tracking verification

The local service reported liveEnabled=false. No real running-status retrieval was verified. Chrome tested the actual community timetable alongside manual delays, both sliders, 345-minute delays, switching modes, retaining selections, mobile width and alternative recommendations. The isolated Auto suite checked both origin dates, refresh cooldown, periodic updates, changes to either train, risk escalation, unavailable and stale feeds, retention of the last known delay, backoff and polling suspension in Manual mode. Boundary tests include margins of 10, 9, 1, 0 and −1 minutes.

## Railway integration evidence

- Local Chrome used the actual indexed timetable to search Chennai Central to Bengaluru, select both Ghaziabad–Hapur–Amroha legs and open the route, train lookup and schematic map. The map overlay was checked with external browser traffic blocked. Tile availability was not verified.
- A real Open-Meteo request returned station weather through the Vite proxy. Low visibility, stale running reports, projected alternatives and unsupported distances have isolated tests.
- Live train observations, Google OAuth, production SMTP, deployed permissions, CloudWatch alarm delivery and end-to-end SNS inbox delivery remain unverified. See [provider setup and demo script](README.md).
- Booking, PNR and NTES are external handoffs. Community schedules are incomplete. No seat, price, official warning or historical prediction feed is connected.

## Regression evidence

- **PASS** 43 Python tests, 18 Node frontend tests, 3 Render adapter tests, 4 signed-token tests and 4 Moto integration tests. ESLint, Ruff, TypeScript, cfn-lint, production build and ZIP integrity passed. Vite ignored Lucide's module-level use-client directives with warnings.
- **PASS** tests/browser.cjs exercised Chrome at 375, 390, 768, 1024 and 1440 px. It checked page widths, landing artwork, focus, theme, Hindi switching, navigation, simulator changes, journey edit, cancellation dialog dismissal and acceptance, history, alternatives navigation, settings and empty notifications. No uncaught page errors or unexpected request failures were recorded. This was a smoke check, not a full accessibility certification.
- **PASS with intercepted Supabase HTTP responses** registration validation, password strength, visibility toggle, duplicate submit protection, unverified-account redirect, duplicate email, verification rejection and success, resend, password recovery and reset, failed and successful password sign-in, refresh persistence, sign-out, re-login and 401 redirect. Private browser records were isolated fixtures. **BLOCKED** real Supabase email confirmation, token refresh, deployed JWT enforcement, API Gateway CORS, Amplify hosting and RailRadar access.
- **PASS** direct local HTTP checks returned 401 for anonymous state/save, 400 for empty simulation and 200 for valid simulation. Backend logs matched. Static review found no hardcoded operational records, credentials, fixed results, fake deliveries or test identity in the built assets.

## Fixes and remaining risks

Four new regression tests initially failed on malformed station data, missing email claims, date spillover and an extra SNS recipient. All passed after fixes. Also added request IDs for save retries, conditional archived-journey deletion, expiry handling on both dashboard and tracking, a missing-update simulator control, session cleanup, stronger form validation, focus styling and risk contrast. Removed passenger Lambda publish permission and unnecessary index access. npm audit reported two high-severity dependency findings before the lockfile update and zero afterward.

**NOT IMPLEMENTED** automatic reconciliation after an ambiguous SNS publish. A crash after the conditional alert claim may lose an email. Submitted means accepted by SNS. Sequential monitoring can accumulate a backlog under heavy load. Deleting a journey removes its history entry, while notification records remain and temporary observations expire independently. The browser suite does not exhaustively test every translation, keyboard path or provider variation.

## Run and reproduce

Use Node 22.12+, Python 3.10+ and Chrome. Run from the project directory in separate terminals.

```sh
python3 backend/local.py
```

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

Open [FogGuard](http://127.0.0.1:5173/#/simulator). For the isolated browser suite use the unconfigured local app with ports 5173, 5198, 5199 and 8787 available. Run in a third terminal.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r authorizer/requirements.txt 'moto[dynamodb,sns]==5.2.7' ruff cfn-lint
npm test
npm run test:ui
PYTHONPATH=backend python tests/aws_local.py
PYTHONPATH=backend python tests/render_local.py
python -m pip install -r backend/requirements.txt
# With local PostgreSQL initdb and pg_ctl on PATH
sh tests/postgres.sh
PYTHONPATH=authorizer python tests/authorizer_local.py
npm install --prefix .venv/browser playwright-core@1.66.1
NODE_PATH="$PWD/.venv/browser/node_modules" npm run test:browser
NODE_PATH="$PWD/.venv/browser/node_modules" node tests/rail-browser.cjs
NODE_PATH="$PWD/.venv/browser/node_modules" node tests/monitor.cjs
NODE_PATH="$PWD/.venv/browser/node_modules" node tests/dropdowns.cjs
npm run lint && npx tsc --noEmit && ruff check backend tests
cfn-lint -t template.yaml && npm audit && npm run build
```

## Authentication follow-up

**Release check blocked.** Read-only Supabase settings returned HTTP 200 with email signup enabled, automatic confirmation on and Google off. The new release check correctly returned failure. No remote configuration changed. Enable Confirm email and verify real inbox delivery before release. Both anonymous state and save returned HTTP 401. The Render path requires the new private Supabase table and RLS policy. The schema and import passed isolated PostgreSQL tests. Hosted application is pending approval. AWS derives the passenger partition from verified identity. Local SQLite uses the verified user namespace. The hosted redirect allowlist and production IAM remain unverified.

## Before submission

**BLOCKED for cloud sign-off.** Follow [README](README.md) for the RailRadar secret, AWS SAM deployment, exact frontend origin, Supabase project settings, API URL and Amplify build. Verify a real registration link, recovery link and separate SNS confirmation link. Compare live train timestamps and platform changes, observe scheduled invocations, test two accounts, and confirm one alert reaches only its intended inbox. The local ZIP contains the Supabase public settings without the AWS API endpoint and must be rebuilt after setting the public variables.

The [organizer](https://www.wemakedevs.org/aws/winter) requests a repository, writeup and demo video under three minutes, plus student verification. The README includes a demo script. Publishing, recording, enrollment and submission were outside this audit.
