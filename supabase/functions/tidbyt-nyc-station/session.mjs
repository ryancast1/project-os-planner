// Use the same transaction lock as the retired NYC workers so a rollback
// cannot spend a refresh token twice. Never return provider error bodies.
export async function stationSession(db, rejected = null, request = fetch, clock = Date.now) {
  return db.begin(async (sql) => {
    await sql`select pg_advisory_xact_lock(568134927)`;
    const rows = await sql`select id, name, decrypted_secret as value
      from vault.decrypted_secrets
      where name in ('netatmo_refresh_token','netatmo_client_id','netatmo_client_secret')`;
    const credentials = Object.fromEntries(rows.map(r => [r.name, r]));
    const entry = credentials.netatmo_refresh_token;
    const id = credentials.netatmo_client_id?.value?.trim();
    const secret = credentials.netatmo_client_secret?.value?.trim();
    if (!entry?.value || !id || !secret) throw Error("Missing station configuration");
    let state;
    try {
      state = JSON.parse(entry.value);
    } catch {
      state = { refresh_token: entry.value.trim() };
    }
    const now = clock();
    // Establish ownership once on handoff. Reuse the saved session thereafter.
    // If another request already replaced a rejected token, use its replacement.
    if (state.renewed_at && state.access_token && state.expires_at > now + 120000) {
      if (state.access_token !== rejected) return state.access_token;
      if (now - state.renewed_at < 60000) throw Error("Station authorization unavailable");
    }
    if (!state.refresh_token) throw Error("Missing station authorization");
    const response = await request("https://api.netatmo.com/oauth2/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: state.refresh_token,
        client_id: id,
        client_secret: secret,
      }),
    });
    if (!response.ok) throw Error("Station renewal failed");
    const { access_token, refresh_token, expires_in } = await response.json();
    const lifetime = Number(expires_in);
    if (typeof access_token !== "string" || !access_token ||
        typeof refresh_token !== "string" || !refresh_token ||
        !Number.isFinite(lifetime) || lifetime <= 0)
      throw Error("Incomplete station renewal");
    const saved = JSON.stringify({
      access_token, refresh_token, renewed_at: now, expires_at: now + lifetime * 1000,
    });
    await sql`select vault.update_secret(${entry.id}::uuid,${saved})`;
    return access_token;
  });
}
