const origin = "https://mapuna.github.io";
const post = /^\/posts\/[a-z0-9][a-z0-9-]{0,119}\/$/;
const verifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function reply(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function readBody(request, limit) {
  // Bound the bytes even for requests without Content-Length.
  let bytes = 0;
  let text = "";
  const decoder = new TextDecoder();
  for await (const chunk of request.body) {
    bytes += chunk.length;
    if (bytes > limit) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

async function submit(env, {page, author, body, website, token}) {
  if (!post.test(page) || website !== "" ||
      typeof author !== "string" || !author.trim() || author.length > 60 ||
      typeof body !== "string" || !body.trim() || body.length > 3000 ||
      typeof token !== "string" || !token || token.length > 2048) return reply(400);

  if (!env.TURNSTILE_SECRET) return reply(503);
  const response = await fetch(verifyURL, {
    method: "POST",
    body: JSON.stringify({secret: env.TURNSTILE_SECRET, response: token}),
    headers: {"Content-Type": "application/json"},
  });
  if (!response.ok) return reply(503);
  const check = await response.json();
  if (check.success !== true || check.hostname !== "mapuna.github.io" ||
      check.action !== "comment") return reply(403);

  await env.DB.prepare("INSERT INTO comments (page, author, body) VALUES (?, ?, ?)")
    .bind(page, author.trim(), body.trim()).run();
  return reply(202);
}

async function handle(request, env) {
  if (request.headers.get("Origin") !== origin) return reply(403);
  const {pathname, searchParams} = new URL(request.url);
  const comments = pathname === "/comments";
  const read = comments && request.method === "GET";
  if (!read && (request.method !== "POST" || (!comments && pathname !== "/event"))) {
    return reply(404);
  }

  const limiter = comments && !read ? env.SUBMISSIONS : env.TRAFFIC;
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await limiter.limit({key})).success) return reply(429);

  if (read) {
    const page = searchParams.get("page");
    const before = Number(searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
    if (!post.test(page) || !Number.isSafeInteger(before) || before <= 0) return reply(400);
    const {results} = await env.DB.prepare(
      "SELECT id, created, author, body FROM comments " +
      "WHERE approved = 1 AND page = ? AND id < ? ORDER BY id DESC LIMIT 51"
    ).bind(page, before).all();
    return reply(200, {items: results.slice(0, 50), more: results.length > 50});
  }

  // Browser fetch with a string body uses text/plain, avoiding a CORS preflight.
  let data;
  try {
    data = await readBody(request, comments ? 24000 : 256);
  } catch {
    return reply(400);
  }
  if (typeof data?.page !== "string") return reply(400);
  if (comments) return submit(env, data);

  const {page, event} = data;
  if (page !== "/" && page !== "/about.html" && !post.test(page)) return reply(400);
  if (!["visit", "view"].includes(event) &&
      !(post.test(page) && ["minute", "end"].includes(event))) return reply(400);
  await env.DB.prepare(
    "INSERT INTO metrics (page, event) VALUES (?, ?) " +
    "ON CONFLICT (day, page, event) DO UPDATE SET count = count + 1"
  ).bind(page, event).run();
  return reply(204);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch {
      return reply(503);
    }
  },
};
