import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import worker from "../worker/worker.mjs";

const page = "/posts/colophon/";
const origin = "https://mapuna.github.io";
const comment = {page, author: "Guest", body: " test ", website: ""};
function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8"));
  t.after(() => db.close());
  const env = {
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

test("comments stay private until approved and belong to one post", async t => {
  const {db, send} = setup(t);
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

test("repeated comments are acknowledged once in the queue", async t => {
  const {db, send} = setup(t);
  for (let i = 0; i < 2; i++) assert.equal((await send("/comments", comment)).status, 202);
  assert.equal(db.prepare("SELECT count(*) AS n FROM comments").get().n, 1);
});

test("the standalone thread works without scripts and escapes public comments", async t => {
  const {db, env} = setup(t);
  const url = "https://api.test/thread?page=" + page;
  const read = () => worker.fetch(new Request(url), env);
  const post = from => worker.fetch(new Request(url, {
    method: "POST", headers: {Origin:from},
    body: new URLSearchParams({...comment, body: "<b>text</b>", author: "A & B"}),
  }), env);
  assert.equal((await post(origin)).status, 403);
  assert.equal((await post("https://api.test")).status, 202);
  const pending = await (await read()).text();
  assert.doesNotMatch(pending, /<script|text&lt;|<b>text/);
  assert.match(pending, /<form method="post"/);
  db.exec("UPDATE comments SET approved = 1");
  const published = await (await read()).text();
  assert.match(published, /&lt;b&gt;text&lt;\/b&gt;/);
  assert.match(published, /A &amp; B/);
});

test("reject spam and oversized requests", async t => {
  const {env, send} = setup(t);
  for (const fields of [{website: "bot"}, {body: " "}, {author: ""},
                        {body: "a".repeat(3001)}, {body: "https://a ".repeat(4)}, {body:"<script>spam</script>"}, {page: "/"},
                        {extra: "x".repeat(25000)}]) {
    assert.equal((await send("/comments", {...comment, ...fields})).status, 400);
  }
  assert.equal((await send("/comments", comment, "https://other.test")).status, 403);
  env.SUBMISSIONS.limit = () => ({success: false});
  assert.equal((await send("/comments", comment)).status, 429);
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
