# Ransom’s site accounts, contact and group chat

Render copies only `index.html` to the published site. Account and Contact actions send JSON to the Supabase Edge Function named `ransom-contact`. A saved session is checked when the page loads. Guest browsing does not require a session.

## Accounts

Apply `accounts.sql` after `contact.sql`, then deploy the updated function before publishing the HTML. This uses only the private `ransom_site` schema and service-only RPCs. These accounts do not log in to Chop Swag. They have no email address, email approval or password recovery.

Signup reserves a case-insensitive username and signs in atomically. A returning login never creates an account. The function rate-limits attempts before deriving a PBKDF2-SHA256 verifier with a random salt and 600,000 iterations. The browser stores an opaque 30-day session token in local storage. The database stores its SHA-256 digest. Logging out revokes that session only. Protect the page against script injection since scripts on the site can access the token. Keep credentials and request bodies out of logs.

Public chat uses a generated alias by default. A signed-in visitor may opt in to showing their username for the current page. The function derives that name from a valid session on each post. It rejects expired tokens and ignores user-supplied aliases.

## Server setup

1. Apply `contact.sql` once on a Supabase project with pg_cron. The migration creates the private `ransom_site` schema, two RPCs limited to the service role and a cleanup job.
2. Set the two rows of `ransom_site.inboxes` privately with recipient keys `nathan` and `ransom`. Never put delivery addresses in this repository. The function resolves `both` from those rows.
3. Set the Resend key and verified sender as server secrets `ACCOUNT_EMAIL_API_KEY` and `ACCOUNT_EMAIL_FROM`. Deploy `index.ts` and `handler.ts` together with JWT verification off for anonymous visitors. The handler limits origins, accepts only fixed operations and applies rate limits on the server. The origin allowlist is for browser access and does not replace abuse controls.
4. When moving domains or projects, update the allowed origin in `handler.ts` and the function URL in the Contact script.

## Privacy and moderation

Email uses a plain-text message with an optional subject. The server sends it through Resend and returns a success flag after provider acceptance. It stores no subject or message body for email. It uses a request UUID for retries. The public chat shows the most recent 60 unflagged messages from the last seven days. Each page load gets a generated alias. The text filters are best effort. The Report button hides the post immediately. In the Supabase dashboard, review flagged posts in `ransom_site.messages`. To restore one, clear its `flagged_at` timestamp. The daily job removes old chat rows and rate-limit records. Rate limits use a rotating, keyed hash of the network address.

## Tests

Run `node --experimental-strip-types --test server/handler.test.mjs` with Node 24. The tests use simulated email delivery and storage. No live keys or addresses are needed. After applying the SQL, run `accounts.test.sql` as database owner to check grants, username uniqueness, login limits, expiry and logout. It rolls back all test records.

## Online 3D Dominoes

Apply `domino-rooms.sql` once in the same project as Star Putt. Run `node server/domino-bundle.mjs` and deploy its output as `index.ts` in the `domino-rooms` Edge Function. Redeploy whenever the shared Domino rules change. Guest access uses a six-digit room invitation and a per-tab seat secret, with JWT verification off. The database RPC only accepts the service role. The browser receives its own hand, the public table and counts. Both players must request the next deal.

The function accepts the production site origin. Each player can resume in the same tab for three minutes after their last heartbeat. Leaving closes both seats. Inactive room data expires after 15 minutes and a scheduled cleanup runs every ten minutes. The room never stores account details. Run `npm test` for the server and rules tests.

## Full songs in Drip Cat

Deploy `suno-index.ts` as the entry point with `suno.ts` in the separate Supabase function named `ransom-suno`. Its own authentication uses a public OAuth client with PKCE, so gateway JWT verification is off for this function. The registered redirect is exactly https://ransommccauley.com/. Keep the public client ID in sync in `index.html` and `suno.ts`. If changing domains, register a new redirect with the provider and update the exact origin in both places.

Without a connected account, Song Studio uses Instant mix locally. An eligible user can choose Full song and connect their own music account. The default session is held in memory for up to 30 minutes.

Remembering a connection is opt-in on trusted browsers. This requests offline access and stores sealed capabilities in IndexedDB under a non-exportable browser key for up to 30 days. No raw provider credentials go to the browser. The renewal ticket cannot call music tools. Only refresh it on an explicit creation request, and preserve the original deadline when rotating. Disconnect removes the local connection and asks the provider to revoke the grant. Anyone with access to the same browser profile and site identity can use a remembered connection.

Only creation and progress checks for the returned clips go through MCP. Never log request bodies or send authentication tickets to the chat database. A request uses the connected account’s credits. The bridge makes no purchases, downloads or public posts. Songs remain hosted by Suno. Local song records and conversation references stay in this browser, separated by site username. Guests on a shared browser use the same guest space.

Run `npm test` with Node 24. The music connection tests mock the provider and spend no credits.

## Secret Santa multiplayer

Apply `secret-santa-rooms.sql` in the same Supabase project after `contact.sql` has created the private `ransom_site` schema. Run `node server/secret-santa-bundle.mjs` and deploy its output as the `secret-santa-rooms` Edge Function with gateway JWT verification off. The function uses the existing `SUPABASE_URL` and service-role secret. It accepts only `https://ransommccauley.com` as its browser origin. Room state expires after 20 minutes and contains hashed per-tab seat keys, player display names, assignments and guesses. The browser never receives another player's gift choice or the giver mapping before the reveal. Rooms support three or four players. Run `node --test tests/secret-santa-rooms.test.mjs` to test the room flow without live credentials.

## Drip Cat’s computer

Deploy `computer-index.ts` with `computer.mjs` and `research.mjs` as the separate `ransom-computer` function in the same project as `ransom-contact`. Guest use is intentional. Gateway JWT verification is off, and the handler issues and verifies its own short-lived, site-bound search passes. These are public guest passes, not proof of identity. Allow only the production origins specified in the handler.

The only service-role RPC used is the existing `arcade_account_rate_limit(key_hash, maximum)`. Give it separate HMAC-derived buckets for this feature. Limit requests to 24 per network and 180 overall in an hour. Keep the service secret in the runtime. No schema changes, account sessions, new packages or paid API credentials are needed. The function does not persist questions, pages or answers.

Only the current web question goes to keyless Firecrawl search. Wikipedia article search can receive keywords from that question as a fallback for general facts. SafeSearch, a source allowlist and best-effort filters limit results. Provider limits can reduce availability. Never send a paid key or switch to a paid endpoint when the free quota runs out. Remote content is untrusted text. Do not execute it, use it for tool instructions or accept arbitrary fetch destinations.

Recent NFL, NBA, MLB and NHL score or schedule requests use fixed ESPN scoreboard endpoints. The browser requests them directly without credentials, with the same lookup on the Edge Function if that fails. Only the league and calendar filters go to ESPN. Results show up to four games in Pacific time. Empty boards and outages are distinct. The full-window browser uses per-chat, in-memory tabs with an explicit control handoff. It shows plain text sources and can open approved HTTPS pages. Wikipedia and National Park Service pages can be displayed in a sandboxed frame on request. Other sites open through a separate, user-activated link. Never forward chat history to websites or allow an arbitrary proxy destination.

The static page includes the search policy and score lookup from `research.mjs` between the marker comments with exports removed. Keep both in sync. Run `npm test`, verify a guest lookup on the deployed endpoint, and test the route `/#computer` after publishing the HTML. Local site search, the calculator and the browser notebook do not call the function. As with chat history, guests share local storage within a browser profile.
