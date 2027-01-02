import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import worker from "../worker/worker.mjs";

const page = "/posts/colophon/";
const origin = "https://mapuna.github.io";
const comment = {page, author: "Guest", body: " test ", website: "", token: "abc"};
const valid = {success: true, hostname: "mapuna.github.io", action: "comment"};

function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8"));
  t.after(() => db.close());
  const env = {
    TURNSTILE_SECRET: "test-secret",
    SUBMISSIONS: {limit: () => ({success: true})},
    TRAFFIC: {limit: () => ({success: true})},
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return {bind: (...args) => ({
          run: () => stmt.run(...args),
          all: () => ({results: stmt.all(...args)}),
        })};
      },
    },
  };
  const send = (path, data, from = origin) => worker.fetch(new Request("https://api.test" + path, {
    method: data ? "POST" : "GET",
    body: JSON.stringify(data),
    headers: {Origin: from},
  }), env);
  return {db, env, send};
}

test("a verified submission stays private until approved and belongs to one post", async t => {
  const {db, send} = setup(t);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.deepEqual(JSON.parse(options.body), {secret: "test-secret", response: "abc"});
    return Response.json(valid);
  });
  const thread = "/comments?page=" + page;
  assert.equal((await send("/comments", comment)).status, 202);
  assert.deepEqual((await (await send(thread)).json()).items, []);
  db.exec("UPDATE comments SET approved = 1");
  const {items} = await (await send(thread)).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].body, "test");
  assert.deepEqual((await (await send("/comments?page=/posts/other/")).json()).items, []);
  assert.deepEqual((await (await send(thread + "&before=1")).json()).items, []);
});

test("verification fails closed for invalid tokens, hosts, actions and outages", async t => {
  const {send, db, env} = setup(t);
  for (const result of [{success: false}, {hostname: "other.test"}, {action: "other"}]) {
    t.mock.method(globalThis, "fetch", async () => Response.json({...valid, ...result}));
    assert.equal((await send("/comments", comment)).status, 403);
    t.mock.restoreAll();
  }
  t.mock.method(globalThis, "fetch", async () => { throw Error("offline"); });
  assert.equal((await send("/comments", comment)).status, 503);
  delete env.TURNSTILE_SECRET;
  assert.equal((await send("/comments", comment)).status, 503);
  assert.equal(db.prepare("SELECT count(*) AS n FROM comments").get().n, 0);
});

test("reject spam and oversized requests before contacting Turnstile", async t => {
  const {env, send} = setup(t);
  const check = t.mock.method(globalThis, "fetch", async () => Response.json(valid));
  for (const fields of [{website: "bot"}, {body: " "}, {author: ""},
                        {body: "a".repeat(3001)}, {token: ""}, {page: "/"},
                        {extra: "x".repeat(25000)}]) {
    assert.equal((await send("/comments", {...comment, ...fields})).status, 400);
  }
  assert.equal((await send("/comments", comment, "https://other.test")).status, 403);
  env.SUBMISSIONS.limit = () => ({success: false});
  assert.equal((await send("/comments", comment)).status, 429);
  assert.equal(check.mock.callCount(), 0);
});

test("metrics are write-only, aggregated and restricted to known events", async t => {
  const {db, send} = setup(t);
  for (const event of ["visit", "view", "view", "minute", "end"]) {
    assert.equal((await send("/event", {page, event})).status, 204);
  }
  for (const path of ["/event", "/metrics", "/admin"]) {
    assert.equal((await send(path)).status, 404);
  }
  for (const data of [{page, event: "custom"}, {page: "/", event: "minute"},
                      {page: page + "?email=guest", event: "visit"}]) {
    assert.equal((await send("/event", data)).status, 400);
  }
  const counts = db.prepare("SELECT * FROM metrics").all();
  assert.equal(counts.length, 4);
  assert.deepEqual(Object.keys(counts[0]), ["day", "page", "event", "count"]);
  assert.equal(counts.find(row => row.event === "view").count, 2);
});
