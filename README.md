# FogGuard · Never Miss Your Connection

A React/Vite passenger app and Python service for Render or AWS Lambda for Indian Railways connections. All journey times use Asia/Kolkata. Railway access depends on an independent provider. Check station announcements before acting on estimates.

## Release status and deployment

Start with the [Render and Vercel deployment guide](DEPLOYMENT.md) and [verification report](HACKATHON_READINESS.md). The timetable, explicit simulations and session alerts work locally. Real live train reports are unavailable without authorized RailRadar access. Confirm email is currently disabled on the configured Supabase project. Resolve this before public signup.

Render uses the same Python risk engine and Supabase identity checks with Supabase PostgreSQL storage on the free tier. Set VITE_API_URL to the HTTPS service origin plus /api. No Render disk is required. Apply supabase/storage.sql and follow the optional SQLite import in DEPLOYMENT.md before release. Scheduled monitoring and SNS require the separate AWS path. No credentials belong in the browser except the public Supabase settings.

## Run the guest experience

Use Node 22.12+ and Python 3.10+. From the project directory run these commands in separate terminals.

```sh
python3 backend/local.py
```

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

Open [the guest simulator](http://127.0.0.1:5173/#/simulator). Both processes must be running. Vite proxies public requests to 127.0.0.1:8787. No environment file, paid provider, user account or AWS access is needed for the seven fictional scenarios. The [manual calculator](http://127.0.0.1:5173/#/simulator/manual) still accepts custom dates and optional timetable codes.

### Guest data boundary

The browser sends two train labels, three stations, both scheduled times in IST, delays, report ages and transfer inputs to POST /simulate with demo set to true. The shared interchange is entered once. The dedicated demo provider uses a fictional clock ten minutes before scheduled arrival and three fictional departures relative to the original departure. It calls the same transfer, assessment and filtering functions as the monitor. It never queries a real timetable, saves passenger data, or sends email. Reloading starts a new demo session.

## Enable sign-in

FogGuard uses Supabase Auth for identity and a private Supabase database schema for Render saves. The public simulator runs without credentials. The guest server on port 8787 serves public railway lookups and simulations. On macOS, set FOGGUARD_LOCAL_ACCOUNTS=1 in .env.local and leave VITE_API_URL unset to start a separate loopback account service with npm run dev. It verifies bearer tokens with Supabase and stores per-user records in ~/Library/Application Support/FogGuard/journeys.sqlite3. These records are separate from AWS. Live observations need RAILRADAR_KEY in the server environment. Scheduled monitoring and email alerts require AWS. Use Render for hosted saved journeys or AWS for scheduled monitoring and notifications.

1. Open [Supabase Dashboard](https://supabase.com/dashboard), select the project and click **Connect** or **Copy project URL and API keys**. Copy the HTTPS project URL and the **Publishable** key. Under **Project Settings → API Keys** an older project can instead use the public legacy anon key. Never copy a secret key, service_role key, database password or JWT signing secret to the frontend.
2. Create .env.local next to package.json and set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. For legacy clients leave the latter blank and set VITE_SUPABASE_ANON_KEY. Set VITE_API_URL to the HTTPS ApiUrl output of the updated SAM stack, without /api. The first two settings enable account access independently of the AWS endpoint. Restart Vite. On Amplify, set the same public variables before rebuilding.
3. Under **Authentication → Sign In / Providers** enable Email and new signups. Keep **Confirm email** enabled in each environment. Use separate development and production projects. Use a verified SMTP sender for real passenger traffic. Default Supabase email delivery can be limited to organization members.
4. Under **Authentication → URL Configuration** set Site URL to `http://127.0.0.1:5173`. Allow `http://127.0.0.1:5173/` and `http://127.0.0.1:5173/?flow=recovery`. Keep `http://127.0.0.1:5173/?flow=confirm` for older email links. If using localhost, also allow `http://localhost:5173/` and `http://localhost:5173/?flow=recovery`. Keep the signup template link set to `{{ .ConfirmationURL }}`. Never include a hash route in these URLs.
   - Start Vite before opening an email. Use the latest link on the computer running Vite, in the same browser profile and origin used to register. A phone resolves loopback to itself. If the link was already consumed, try signing in before resending.
   - For production set Site URL to the actual HTTPS origin, allow its root and /?flow=recovery, and remove development origins from the production project. Leave VITE_APP_URL empty for automatic origin detection or set it to the canonical public app URL and rebuild. Register on that same origin for PKCE. Configure the host to serve index.html at the callback root.
5. Check **Project Settings → JWT Keys** for an active ES256 or RS256 signing key. The Lambda authorizer validates signatures against the project JWKS, issuer, expiry, session ID, email and authenticated role/audience. A project with only HS256 signing must [migrate signing keys](https://supabase.com/docs/guides/auth/signing-keys) before private API use. A legacy anon client key is independent of the access token signing algorithm. Sign out invalidates the refresh session. Previously issued access tokens remain valid until expiration.

### Production authentication check

Run `node --experimental-strip-types scripts/check-auth.mjs` with the target environment configured. This read-only check must succeed before release. On 18 December the configured project reported automatic email confirmation enabled. Turn on **Confirm email** under Supabase Authentication → Providers → Email in an authorized project and recheck. Existing automatically confirmed identities may need a separate ownership review. Verify a new confirmation and recovery link end-to-end in the same browser. Public settings cannot prove SMTP delivery or the redirect allowlist.

### Google and abuse protection

Enable Google in Supabase Auth only after configuring the OAuth web client. Add the callback shown in the Supabase Google provider panel to Google Cloud authorized redirect URIs. Store the client secret in Supabase. Add the exact FogGuard redirect URL `http://127.0.0.1:5173/?flow=oauth` to the local allowlist and the corresponding HTTPS URL to the production project. Then set `VITE_GOOGLE_AUTH=true` and rebuild. The app exchanges PKCE codes and checks the user with Auth before opening private routes. Leave the flag off otherwise.

Configure Auth rate limits and a verified SMTP sender per environment. The browser adds a 60-second resend cooldown. API Gateway throttles requests across the stage. Before a public rollout set per-client quotas at the edge and test malicious traffic and provider spending limits.

### Existing Cognito installations

Do not apply this template directly over an existing Cognito stack. First back up DynamoDB, record the old pool/client and topic ARNs and preserve the old stack. Use a separate new stack for cutover, or deploy a retention-only change to the old template with DeletionPolicy and UpdateReplacePolicy Retain on Pool, Client and Store before removal. Review the CloudFormation change set. Stop old monitoring before enabling replacement schedules. Never transfer passwords, subscriptions or ownership by email alone. Require proof of control of both accounts or a manually verified recovery process. Maintain an audited one-to-one mapping of old sub to new issuer and UUID. Copy only verified records into the new namespace with conditional writes, check counts and ownership, and retain the source for rollback. Reconfirm SNS subscriptions on the new stack. No migration runs automatically.

## Railway data and coverage

Search is available without an account. Select a station suggestion and choose the local boarding day. Search results use IST. A travel class filter retains rows with unknown classes, which passengers must confirm. In Plan a journey choose boarding and destination first to see suggested transfers, or specify the interchange yourself. Select each service and expand its timeline for sources and booking links. Direct trips are saved from search. Direct trips finish at scheduled arrival and have no connection alert. Cancel and reselect to change a direct trip.

The public POST /rail endpoint supports config, station, train, between, suggest, route, live and weather. Private requests still require a validated Supabase bearer token. Local SQLite and hosted PostgreSQL update on read. Only the AWS worker monitors saved connections with the browser closed.

The indexed [community timetable](https://github.com/prasenjit-27/Indian-Railway-Data/tree/1dc0ddbc6a06b09ef69d4825ff3127c1f29640fa) contains 8,990 stations and 5,187 service records from the 30 August 2026 revision. See [MIT notice](backend/INDIAN-RAILWAY-DATA-LICENSE). This snapshot spans India but has gaps, historic services and no guarantee of operation on a specific date. The revision date describes the source, not timetable validity. Confirm on official systems before travelling. Never substitute geodesic distance for track kilometres. This revision lacks reliable intermediate mileage, so only reported distances appear.

To refresh, review the upstream licence, commit date, coordinates, running days, route order and distance semantics. Pin the full reviewed SHA and commit date. This reproduces the current snapshot.

```sh
python3 scripts/ingest.py 1dc0ddbc6a06b09ef69d4825ff3127c1f29640fa --source-date 2026-08-30
npm test
```

Use `--directory PATH` for already downloaded stations.json and trains.json. Ingestion atomically replaces backend/india.json.gz. Restart both development servers or rebuild and redeploy SAM after review. The snapshot provides train lookup, route geometry, transfer suggestions and schedule fallback. A valid empty provider result stays empty. Scheduled results never count as running observations.

[Open-Meteo](https://open-meteo.com/en/docs) supplies model estimates at station coordinates, cached for 15 minutes. There is no official warnings feed. With WEATHER_RISK=1, fog or visibility below LOW_VISIBILITY metres limits confidence at the interchange without adding delay minutes. Weather failure leaves the railway assessment independent. Review [usage terms](https://open-meteo.com/en/terms) before commercial use and configure a licensed endpoint if needed. Leaflet displays station coordinates over [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) only when opened. The dashed path joins stations schematically. Arrange production tile capacity before scaling. Booking, NTES and PNR open external sites in new tabs. No ticket, fare or seat transaction occurs in FogGuard.

### Monitoring a selected pair

In [Plan a journey](http://127.0.0.1:5173/#/planner), select both services and scroll to Connection monitor. Auto checks the two origin dates independently through the server-side RailRadar adapter. Successful reports show their provider timestamp in IST. The default refresh period is 120 seconds with a 60-second minimum and exponential backoff per failed feed. Polling stops when the pair is cleared, the planner closes or Manual is selected. Saved journeys use the separate monitoring path described below.

The monitor appears between train selection and transfer settings. Refresh status is available after a 60-second cooldown, subject to failure backoff. Automatic polling defaults to 120 seconds. Switching modes keeps the pair and manual values. Manual starts with blank delays. Use the 0–300 minute sliders or enter whole minutes up to 10,080. Enter each delay in whole minutes, explicitly using zero for on time. Leave platform confirmation unchecked when uncertain. The preview uses the shared risk API and looks for up to three feasible scheduled alternatives on the original connection date. Confirm operation and seats separately. Manual inputs stay out of saved journeys, live notifications and provider reports.

To test locally, run `NODE_PATH="$PWD/.venv/browser/node_modules" node tests/monitor.cjs` with Playwright Core, Chrome and both local servers running. This suite intercepts provider responses and advances the browser clock. Run tests/rail-browser.cjs with the same command and no configured provider to exercise real timetable selection and the manual fallback. Neither suite establishes live provider connectivity.

## Railway API configuration

Use an authorized [RailRadar](https://railradar.in/docs) account with access to all three documented operations. Check quota, attribution, caching, data retention and redistribution rights for your plan before enabling passenger use. This independent service does not guarantee coverage. There is no scraping or fallback feed.

* [Station lookup](https://railradar.in/docs/search-stations) uses the station name or code and supports Hindi queries.
* [Trains between stations](https://railradar.in/docs/trains-between-stations) takes the departure date at the boarding station. FogGuard filters exact station pairs, computes overnight arrival from route day offsets and derives each service's origin date. Search trains by choosing stations and dates.
* [Running status](https://railradar.in/docs/live-train-status) takes the train number and origin date. FogGuard uses the matching halt's actual event when present. Otherwise it adds the reported train delay to the timetable. Projections assume the current delay persists. Unsupported early running, missing live coverage, exceptions and mismatched runs can yield Unknown.

For live status, export RAILRADAR_KEY before starting both the Python server and Vite. The standalone guest server does not load .env.local. With zsh use `read -rs 'RAILRADAR_KEY?Provider key: '` followed by `export RAILRADAR_KEY`. No key is needed for risk calculations. Supply valid transfer and destination codes and optionally the original train number in the simulator. Search is restricted to the scheduled connection departure date in IST. Results exclude past scheduled departures and the specified service. They are ordered by earliest boardable departure, then arrival. For monitored transfers the worker rechecks up to five viable direct onward candidates when credentials exist. It drops confirmed cancellations and departures, applies available fresh delays and reranks. Alternatives cover the original onward date only. Verify operations, platforms and seats separately. LIVE_REFRESH defaults to 120 seconds with capped exponential backoff. Set it according to provider quota.

In AWS store the raw API key as an **Other type of secret → Plaintext** value in Secrets Manager in the stack region using the default encryption key. Pass its full ARN as RailSecretArn. Only backend functions read it. Never add the key to Amplify. Replace backend/rail.py to change providers while preserving stations, services, observe and Unavailable. The adapter uses X-Api-Key over HTTPS, a two-second socket timeout, one bounded retry for transient errors, 45-second live and five-minute schedule and secret caches per warm process. Long rate-limit waits fail closed.

## Alternative AWS deployment when authorized

AWS resources and provider calls can incur charges. Use AWS CLI credentials authorized for CloudFormation, IAM roles, Lambda, API Gateway, S3 packaging, DynamoDB, EventBridge, SNS and Amplify. Install AWS SAM CLI, Docker for container builds, and use an AWS region supporting these services. Keep your stack and secret in the same region.

1. In Amplify Hosting create a manual deployment using **Deploy without Git**. Build with `npm ci && npm run build`, then `(cd dist && zip -qr ../fogguard.zip .)`. Upload that zip to obtain the HTTPS origin. The first build has no AWS connection. Alternatively use an existing Amplify domain or custom domain.
2. Run the following from the repository. Replace the origin with the exact frontend origin without a trailing slash. Enter the existing secret ARN when prompted, or leave it blank to use community schedules without live reports.

```sh
export AWS_REGION=ap-south-1
export SUPABASE_URL="$(sed -n 's/^VITE_SUPABASE_URL=//p' .env.local)"
export ORIGIN='https://your-amplify-domain'
read -r RAIL_SECRET_ARN
sam validate --lint --region "$AWS_REGION"
sam build --use-container
sam deploy --stack-name fogguard --region "$AWS_REGION" --resolve-s3 \
  --capabilities CAPABILITY_IAM --confirm-changeset \
  --parameter-overrides "SupabaseUrl=$SUPABASE_URL" "Origin=$ORIGIN" "RailSecretArn=$RAIL_SECRET_ARN"
aws cloudformation describe-stacks --stack-name fogguard --region "$AWS_REGION" \
  --query 'Stacks[0].Outputs' --output table
```

3. Add ApiUrl to VITE_API_URL as described above. Rebuild and upload a new ZIP or use amplify.yml with the three public variables. Origin must match the app origin exactly including port, without trailing slash. For local testing use a development stack with Origin set to http://127.0.0.1:5173.
4. Test two separate accounts, password recovery, station lookup, journey creation and cancellation. Enable email alerts and complete the separate SNS email confirmation. Compare running times with the provider, check CloudWatch and verify actual delivery before rollout.
5. Disable subscriptions before deleting the stack. The retained DynamoDB table, dynamically created SNS topics, log groups, Amplify app, build artifacts and secret may require separate cleanup.

## Architecture

```mermaid
flowchart LR
  Browser --> Amplify[Amplify Hosting]
  Browser --> Supabase[Supabase Auth]
  Browser --> Gateway[HTTP API]
  Gateway --> Verifier[Lambda request authorizer]
  Verifier -->|public signing keys| Supabase
  Gateway -->|public rail and simulate| Guest[Guest Lambda]
  Gateway -->|authorized| API[Passenger Lambda]
  Events[EventBridge schedule] --> Worker[Monitor Lambda]
  API --> DB[(DynamoDB)]
  Worker --> DB
  Worker --> SNS[SNS passenger email topic]
  Guest --> Rail[RailRadar adapter]
  Guest --> Snapshot[Indexed timetable]
  Guest --> Weather[Open-Meteo]
  Worker --> Weather
  Worker --> Logs[CloudWatch logs and alarm]
  API --> Rail
  Worker --> Rail
  Rail --> Secrets[Secrets Manager]
  Guest --> Engine[Shared risk engine]
  Worker --> Engine
```

The HTTP API uses an uncached Lambda request authorizer on private routes. Only verified identity context reaches the passenger handler. Guest simulation has no table or SNS permissions. Preserve API Gateway-only invoke permissions on passenger functions.

### DynamoDB schema

The on-demand table uses string keys uid and id. A passenger partition uses sb# followed by the issuer hash and Supabase user UUID. Items are profile (verified email and notification topic), j#UUID (journey, selected timetable, phase, next due epoch, latest report, alert state) and n#UUID (message, submission state and SNS message ID when available). Conditional version writes protect edits and alert claims. The sparse Due index uses phase and numeric due. Completed and cancelled records drop due. Separate obs#sub partitions use journey ID plus epoch as sort key and retain observations and assessments for seven days via expires TTL. Archived journeys may be deleted by their owner. Notification records remain separate.

### Decision rules and limits

Safety margin equals expected onward departure minus expected arrival, walking, platform change, accessibility allowance, buffer and uncertainty. The API retains the original margin before uncertainty for compatibility. Use safetyMargin for decisions. The simulator uses editable estimates. A known matching platform removes only the change allowance. Unknown platforms add PLATFORM minutes of uncertainty. No validated station-layout dataset is installed.

Uncertainty adds the oldest report age divided by AGE_DIVISOR (default 2, rounded down), worsening delay trend, unknown-platform allowance and any extra demo allowance. Missing data or age at least STALE (30 minutes) makes the result unverified. Safety margins at or below HIGH (default 0) are critical. Margins greater than HIGH and below SAFE (default 10) are at risk. Margins at least SAFE are safe estimates. Limited confidence is shown separately. For existing stacks set HighMinutes=0 and SafeMinutes=10 explicitly on the next authorized update. Existing stored labels High Risk and Missed both map to Critical in the demo.

The open app compares each active journey with its previous reading. A platform change, changed onward departure, significant incoming delay rise, degrading reliability or worsening severity can trigger a session warning. Ordinary repeats observe COOLDOWN (30 minutes). New critical levels bypass it. The browser notification button requests permission on user action. Browser delivery depends on OS and browser support. No service worker or closed-tab push is provided. Session alerts clear on reload or logout. SNS history is separate.

EventBridge runs every Interval minutes (5 by default, minimum 2). Monitoring begins 60 minutes before boarding and stops at observed onward departure, cancellation or a timeout six hours after scheduled destination arrival plus last known onward delay. LEAD and GRACE are Lambda environment settings in minutes. Each worker processes due records sequentially while time permits. Check backlog and provider quotas before scaling. The UI refreshes saved snapshots every minute. Confirmed subscribers receive first or escalating risks subject to CooldownMinutes (30). Safe resets severity. A conditional claim precedes SNS publication to suppress repeated attempts. A crash after that claim can lose an alert. Submitted means SNS accepted the request. Inbox delivery is not asserted. The SNS SDK retries transient failures up to three total attempts. There is no durable reconciliation after ambiguous submission. Configure an alarm destination and inspect worker logs for provider and subscription failures. This is a hackathon-scale design.

## Verification

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
npm run test:ui
python3 -m pip install ruff cfn-lint -r authorizer/requirements.txt
PYTHONPATH=authorizer python3 tests/authorizer_local.py
PYTHONPATH=backend python3 tests/render_local.py
ruff check backend tests
cfn-lint -t template.yaml
```

Tests are isolated in tests/. They require no AWS or railway credentials. Template lint and local browser tests do not establish cloud or provider connectivity.

## Three-minute judge demonstration

1. **0:00–0:25** Open the guest simulator. Explain the fictional timetable and the shared interchange. Select Safe. The default 45-minute connection has a 27-minute safety margin.
2. **0:25–0:55** Set inbound delay to 19 minutes. The result changes to At risk with eight minutes remaining. Show the warning in Simulation alerts.
3. **0:55–1:25** Increase delay to 32. The margin drops to −5. A critical warning breaks through cooldown. Change to 33 and show that a duplicate does not appear.
4. **1:25–1:55** Select Missed. The first fictional replacement is too early. Show the next feasible departure, wait and spare minutes. No seat is promised.
5. **1:55–2:25** Select Platform change. Set departure platform to match arrival and explain why the change allowance disappears. Adjust walking or mobility minutes.
6. **2:25–2:55** Select Missing updates and Stale updates. Explain the withheld verdict and the last known calculation. End with Alternative service and its fictional source.
