# Tidbyt

The signed-in manager at `/tidbyt` uses the same account as the rest of Project OS. The internal ID `nyc-test` controls a real device. Never seed the production database from the fixtures.

- Push the Next.js app, API routes, renderers, icon and dependency lockfile together. A regular Vercel production build serves both the website and the authenticated screen route.
- Supabase migrations and Edge Functions have a separate release process. Apply migrations in order, then deploy changed workers in `supabase/functions/tidbyt-nyc-*` with their local imports. These workers validate a single-use database claim. No cron jobs are required.
- The station worker renews the existing Netatmo grant inside a transaction under a shared lock. Keep it as the only active refresher for that grant. Do not copy tokens into configuration, URLs or logs.
- For the owner workflow, read `tidbyt_private.phone_guide()` with an authorized database connection. Use revision-checked commands for edits. Preview, review and publish are separate operations. Restoring a release preserves placement settings.
- The GET endpoint uses a separate revocable bearer. POST simulation uses the owner's login and an independent cursor. A successful response only confirms delivery from the server.
- Verify `node --test lib/tidbyt/*.test.mjs` and `npm run build` before deployment. SQL tests in `supabase/tests/tidbyt*.sql` are for disposable databases with synthetic data only. After deployment check unauthenticated denial, the management route and the physical screen's advancing playback counter without exposing a key.
