import { test } from "node:test";
import assert from "node:assert/strict";
import { createDelivery } from "./delivery.ts";
const plan = {
  id: "a",
  ticket: "first",
  revision: 1,
  row: {},
  definition: {},
  cacheKey: "one",
  dwell: 15,
  brightness: 65,
};
function setup() {
  const receipts = [];
  const ops = {
    signal: new AbortController().signal,
    select: async () => plan,
    render: async () => Uint8Array.of(1),
    finish: async (ticket, n) => {
      receipts.push([ticket, n]);
      return { accepted: n > 0, skipped: n === 0 };
    },
  };
  return { deliver: createDelivery(), ops, receipts };
}
test("unavailable renderer gets one fallback attempt without confirming a bad frame", async () => {
  const { ops, deliver, receipts } = setup();
  let count = 0;
  ops.select = async () =>
    count++ === 0
      ? plan
      : { ...plan, ticket: "second", id: "b", cacheKey: "two" };
  ops.render = async () => {
    if (count === 1) throw Error("bad input");
    return Uint8Array.of(2);
  };
  assert.equal((await deliver(ops)).plan.id, "b");
  assert.deepEqual(receipts, [
    ["first", 0],
    ["second", 1],
  ]);
});
test("failure is bounded, with no stale image on an outage or concurrent fetch", async () => {
  const { ops, deliver, receipts } = setup();
  ops.render = async () => new Uint8Array(450001);
  assert.equal(await deliver(ops), null);
  assert.equal(receipts.length, 2);
  for (const reply of [null, { busy: true }]) {
    ops.select = async () => reply;
    assert.equal(await deliver(ops), null);
  }
  assert.equal(receipts.length, 2);
});
test("cached pixels still require a fresh ticket and confirmation, including after a pin change", async () => {
  const { ops, deliver, receipts } = setup();
  await deliver(ops);
  let renders = 0;
  ops.render = async () => Uint8Array.of(++renders + 1);
  ops.select = async (known) => {
    assert.equal(known, "one");
    if (receipts.length === 1)
      return { ticket: "stale", cacheKey: "one", cached: true };
    return { ...plan, ticket: "current", cacheKey: "two", revision: 2 };
  };
  ops.finish = async (ticket) => {
    receipts.push([ticket]);
    return { accepted: ticket === "current" };
  };
  assert.equal((await deliver(ops)).image[0], 2);
  assert.equal(renders, 1);
  assert.equal(receipts.length, 3);
  ops.select = async () => ({
    ticket: "current",
    cacheKey: "two",
    cached: true,
    dwell: 25,
  });
  assert.equal((await deliver(ops)).plan.dwell, 25);
  assert.equal(renders, 1);
});
test("a request timing out during rendering cannot confirm a late result", async () => {
  const { ops, deliver, receipts } = setup();
  const controller = new AbortController();
  ops.signal = controller.signal;
  ops.render = async () => {
    controller.abort();
    return Uint8Array.of(1);
  };
  await assert.rejects(deliver(ops), { name: "AbortError" });
  assert.deepEqual(receipts, []);
});

test("a slow encoder times out and its eventual result cannot advance playback", async () => {
  const { ops, receipts } = setup();
  let attempts = 0;
  ops.select = async () =>
    ++attempts === 1
      ? plan
      : { ...plan, ticket: "next", id: "b", cacheKey: "two" };
  ops.render = async () => {
    if (attempts === 1) await new Promise((resolve) => setTimeout(resolve, 60));
    return Uint8Array.of(2);
  };
  const deliver = createDelivery(10);
  assert.equal((await deliver(ops)).plan.id, "b");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(receipts, [
    ["first", 0],
    ["next", 1],
  ]);
});

test("a cold first selection can return refreshed data in the same request", async () => {
  const { ops } = setup();
  const deliver = createDelivery(2000, 10);
  let picks = 0,
    confirmations = 0,
    ready = false;
  ops.select = async () =>
    ++picks === 1
      ? { ...plan, marketAt: null }
      : {
          ...plan,
          marketAt: 1,
          ticket: "live",
          cacheKey: "live",
          definition: { live: true },
        };
  ops.render = async (_, def) => {
    if (!def.live)
      setTimeout(() => {
        ready = true;
      }, 1);
    return Uint8Array.of(def.live ? 2 : 1);
  };
  ops.finish = async (ticket) => {
    confirmations++;
    return { accepted: !ready || ticket === "live" };
  };
  const result = await deliver(ops);
  assert.equal(result.image[0], 2);
  assert.equal(confirmations, 2);
  assert.equal(picks, 2);
});

test("a slow first station reading can replace even a cached Indoor fallback", async () => {
  const { ops } = setup();
  const deliver = createDelivery(2000, 1, 40);
  let ready = false;
  let cached = false;
  const empty = { ...plan, source: "indoor", dataAt: null };
  ops.select = async (known) => {
    if (ready)
      return { ...plan, cacheKey: "fresh", source: "indoor", dataAt: 123 };
    if (known === "one") {
      cached = true;
      setTimeout(() => {
        ready = true;
      }, 10);
      return { ...empty, cached: true, row: undefined, definition: undefined };
    }
    return empty;
  };
  ops.render = async () => Uint8Array.of(ready ? 2 : 1);
  let initial = true;
  ops.finish = async () => {
    if (initial) return { accepted: true };
    if (ready) {
      initial = true;
      return { accepted: false };
    }
    return { accepted: true };
  };
  assert.equal((await deliver(ops)).image[0], 1);
  initial = false;
  assert.equal((await deliver(ops)).image[0], 2);
  assert.ok(cached);
});

test("idle NFL probability skips without failure and the next NFL dwell is confirmed", async () => {
  const { ops, deliver } = setup();
  const confirmations = [];
  let calls = 0;
  ops.select = async () => ({
    ...plan,
    ticket: String(++calls),
    cacheKey: undefined,
    definition: { renderer: calls === 1 ? "nfl-probability" : "nfl" },
  });
  ops.render = async () =>
    calls === 1 ? null : { image: Uint8Array.of(4), dwell: 80 };
  ops.finish = async (...args) => {
    confirmations.push(args);
    return { accepted: calls === 2, skipped: calls === 1 };
  };
  assert.equal((await deliver(ops)).plan.dwell, 80);
  assert.deepEqual(confirmations, [
    ["1", 0, 0],
    ["2", 1, 80],
  ]);
});

test("dry radar and an idle probability chart can skip back to back", async () => {
  const { ops, deliver, receipts } = setup();
  const apps = ["radar", "nfl-probability", "stocks"];
  ops.select = async () => ({
    ...plan,
    ticket: apps[0],
    definition: { renderer: apps.shift() },
  });
  ops.render = async (_row, def) =>
    def.renderer === "stocks" ? Uint8Array.of(1) : null;
  assert.equal((await deliver(ops)).plan.ticket, "stocks");
  assert.deepEqual(receipts, [
    ["radar", 0],
    ["nfl-probability", 0],
    ["stocks", 1],
  ]);
});
