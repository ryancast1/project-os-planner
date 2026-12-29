import { PbfReader } from "pbf";

// Field numbers from https://gtfs.org/documentation/realtime/proto/
// Decode just the trip updates. Vehicle positions are not additional arrivals.
const url =
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs-nqrw";

function event(tag, info, reader) {
  if (tag === 2) info.time = reader.readVarint();
}
function stopTime(tag, stop, reader) {
  if (tag === 2) stop.arrival = reader.readMessage(event, {}).time;
  if (tag === 3) stop.departure = reader.readMessage(event, {}).time;
  if (tag === 4) stop.id = reader.readString();
  if (tag === 5) stop.status = reader.readVarint();
}
function descriptor(tag, trip, reader) {
  if (tag === 1) trip.id = reader.readString();
  if (tag === 3) trip.date = reader.readString();
  if (tag === 4) trip.status = reader.readVarint();
  if (tag === 5) trip.route = reader.readString();
}
function update(tag, trip, reader) {
  if (tag === 1) reader.readMessage(descriptor, trip);
  if (tag === 2) {
    const stop = reader.readMessage(stopTime, {});
    // 72 St on Second Avenue. The other two 72 St stations have different IDs.
    if (stop.id === "Q03N" || stop.id === "Q03S") trip.stop = stop;
  }
}
function entity(tag, trip, reader) {
  if (tag === 2) trip.deleted = reader.readBoolean();
  if (tag === 3) reader.readMessage(update, trip);
}
function header(tag, feed, reader) {
  if (tag === 2 && reader.readVarint() !== 0)
    throw Error("Expected a full subway feed");
  if (tag === 3) feed.time = reader.readVarint();
}
export function decodeFeed(bytes) {
  const feed = new PbfReader(bytes).readFields(
    (tag, feed, reader) => {
      if (tag === 1) reader.readMessage(header, feed);
      if (tag !== 2) return;
      const trip = reader.readMessage(entity, {});
      if (
        !trip.stop ||
        trip.deleted ||
        !trip.id ||
        !/^[NQRW]$/.test(trip.route)
      )
        return;
      // Exclude canceled/deleted trips and skipped/no-data stops.
      if ([3, 7].includes(trip.status) || [1, 2].includes(trip.stop.status))
        return;
      feed.trips.push(trip);
    },
    { trips: [] },
  );
  if (!Number.isSafeInteger(feed.time)) throw Error("Missing feed timestamp");
  return feed;
}

export function arrivals(feed, now, halfSeconds = 0) {
  const rows = { uptown: [], downtown: [] };
  const seen = new Set();
  for (const { id, date, route, stop } of feed.trips) {
    const at = stop.arrival ?? stop.departure;
    // Apply the walking cutoff to whole displayed minutes before taking two.
    // Uptown is the second page, so check its cutoff when it comes on screen.
    const uptown = stop.id === "Q03N";
    const shownAt = now + (uptown ? halfSeconds : 0);
    const minutes = Math.floor((at - shownAt) / 60);
    const key = [id, date, stop.id].join("/");
    if (
      !Number.isSafeInteger(at) ||
      minutes <= 7 ||
      minutes > 99 ||
      seen.has(key)
    )
      continue;
    seen.add(key);
    const row = uptown ? rows.uptown : rows.downtown;
    row.push({ route, at, minutes });
  }
  for (const row of Object.values(rows)) {
    row.sort((a, b) => a.at - b.at);
    row.splice(2);
  }
  return rows;
}

// Share a short-lived feed across previews and screen requests. Recalculate
// countdowns every time, including when coming back from a temporary outage.
export function createSubway(request = fetch, clock = Date.now) {
  let cached,
    pending,
    retryAt = 0;
  async function refresh() {
    const res = await request(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) throw Error("Subway feed unavailable");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > 2_000_000) throw Error("Oversized subway feed");
    const feed = decodeFeed(bytes);
    const now = clock();
    if (feed.time * 1000 > now + 15000 || now - feed.time * 1000 > 60000)
      throw Error("Subway feed expired");
    if (!cached || feed.time >= cached.time) cached = feed;
    retryAt = Math.min(now + 20000, cached.time * 1000 + 55000);
  }
  return async function board(halfSeconds = 0) {
    if (!pending && clock() >= retryAt) {
      pending = refresh()
        .catch(() => {
          retryAt = clock() + 5000;
        })
        .finally(() => {
          pending = undefined;
        });
    }
    if (pending) await pending;
    const now = clock();
    if (!cached || now - cached.time * 1000 > 60000)
      throw Error("No fresh 72 St predictions");
    return arrivals(cached, Math.floor(now / 1000), halfSeconds);
  };
}
