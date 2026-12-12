# Contact and group chat

Render copies only `index.html` to the published site. The Contact section sends JSON to the separate Supabase Edge Function named `ransom-contact`. It sends no requests until someone chooses Group chat or submits the email form.

## Server setup

1. Apply `contact.sql` once on a Supabase project with pg_cron. The migration creates the private `ransom_site` schema, two RPCs limited to the service role and a cleanup job.
2. Set the two rows of `ransom_site.inboxes` privately with recipient keys `nathan` and `ransom`. Never put delivery addresses in this repository. The function resolves `both` from those rows.
3. Set the Resend key and verified sender as server secrets `ACCOUNT_EMAIL_API_KEY` and `ACCOUNT_EMAIL_FROM`. Deploy `index.ts` and `handler.ts` together with JWT verification off for anonymous visitors. The handler limits origins, accepts only fixed operations and applies rate limits on the server. The origin allowlist is for browser access and does not replace abuse controls.
4. When moving domains or projects, update the allowed origin in `handler.ts` and the function URL in the Contact script.

## Privacy and moderation

Email uses a plain-text message with an optional subject. The server sends it through Resend and returns a success flag after provider acceptance. It stores no subject or message body for email. It uses a request UUID for retries. The public chat shows the most recent 60 unflagged messages from the last seven days. Each page load gets a generated alias. The text filters are best effort. The Report button hides the post immediately. In the Supabase dashboard, review flagged posts in `ransom_site.messages`. To restore one, clear its `flagged_at` timestamp. The daily job removes old chat rows and rate-limit records. Rate limits use a rotating, keyed hash of the network address.

## Tests

Run `node --experimental-strip-types --test server/handler.test.mjs` with Node 24. The tests use simulated email delivery and storage. No live keys or addresses are needed.
