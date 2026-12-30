# Weather · Indoor

The indoor station belongs to one Project OS user. The Home API validates the Supabase session and checks the user ID before contacting Netatmo. It reads measurements on demand. Only encrypted OAuth session data is stored in Supabase.

## Server setup

Apply the `home_netatmo_session` SQL migration in `supabase/migrations` once per database. Configure the following variables in the Next.js server environment. Use `.env.local` for development. Keep them out of source control and the browser bundle.

- `NETATMO_OWNER_ID` is the apartment owner's Supabase Auth user UUID.
- `NETATMO_CLIENT_ID` and `NETATMO_CLIENT_SECRET` identify the Netatmo application.
- `NETATMO_REFRESH_TOKEN` is the initial OAuth refresh token with the `read_station` scope.
- `NETATMO_DEVICE_ID` identifies the indoor base station.

Use the same server settings for instances sharing the connection. If the Netatmo grant is revoked, replace the initial refresh token and restart or redeploy those instances. The new grant supersedes the cached session.
