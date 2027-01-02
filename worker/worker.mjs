const origin = "https://mapuna.github.io";
const post = /^\/posts\/[a-z0-9][a-z0-9-]{0,119}\/$/;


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
  return text + decoder.decode();
}

async function submit(env, {page, author, body, website}) {
  if (!post.test(page) || website !== "" ||
      typeof author !== "string" || !author.trim() || author.length > 60 ||
      typeof body !== "string" || !body.trim() || body.length > 3000) return reply(400);

  // Apply the same rules to the JSON endpoint and the script-free form.
  const text = (author + "\n" + body).normalize("NFKC");
  if ((text.match(/https?:\/\/|www\./gi) || []).length > 3 ||
      /<\s*(?:a\s+href|iframe|script|img\b)|\[url[=\]]/i.test(text) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return reply(400);

  // A single statement also covers simultaneous retries. A repeated submission
  // gets the same acknowledgement without exposing the moderation queue.
  await env.DB.prepare(
    "INSERT INTO comments (page, author, body) SELECT ?1, ?2, ?3 " +
    "WHERE NOT EXISTS (SELECT 1 FROM comments WHERE page = ?1 AND body = ?3 " +
    "AND created >= datetime('now', '-1 day'))"
  ).bind(page, author.trim(), body.trim()).run();
  return reply(202);
}

async function approved(env, page, before) {
  const {results} = await env.DB.prepare(
    "SELECT id, created, author, body FROM comments " +
    "WHERE approved = 1 AND page = ? AND id < ? ORDER BY id DESC LIMIT 51"
  ).bind(page, before).all();
  return {items: results.slice(0, 50), more: results.length > 50};
}

function escapeText(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Top-level navigation works even without JavaScript or cross-site fetch.
async function thread(env, page, before, status = 200) {
  const {items, more} = await approved(env, page, before);
  const notice = {
    202: "Thank you. Your comment is awaiting review.",
    400: "Check the length of your name and comment. Use plain text and up to three links.",
  }[status] || "";
  const posts = items.map(item => '<article><strong>' + escapeText(item.author) +
    '</strong> · ' + escapeText(item.created.slice(0, 10)) + '<p>' + escapeText(item.body) +
    '</p></article>').join("");
  const older = more ? '<a href="?page=' + page + '&amp;before=' + items.at(-1).id +
    '">Older comments</a>' : "";
  const html = '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Comments | Bits and Priors</title><style>html{color-scheme:light dark}' +
    'body{max-width:40em;margin:2em auto;padding:0 1em;font:1.15em/1.5 Georgia,serif;' +
    'overflow-wrap:anywhere}input,textarea,button{display:block;font:inherit;margin-bottom:1em;' +
    'box-sizing:border-box;max-width:100%}textarea{width:100%}article{border-top:1px solid gray;' +
    'padding-top:1em}article p{white-space:pre-wrap}</style><main>' +
    '<a href="' + origin + page + '">Back to the post</a><h1>Comments</h1>' +
    '<p>' + notice + '</p><p>I review each comment before it appears here. ' +
    'Your name or pseudonym and comment will be public if I approve it.</p>' +
    '<form method="post" action="/thread?page=' + page + '">' +
    '<label>Name or pseudonym<input name="author" maxlength="60" required></label>' +
    '<label>Comment (up to 3,000 characters)<textarea rows="5" name="body" maxlength="3000" required></textarea></label>' +
    '<label hidden>Leave blank<input name="website" tabindex="-1" autocomplete="off"></label>' +
    '<button>Submit for review</button></form>' + (posts || '<p>No comments yet.</p>') +
    older + '</main></html>';
  return new Response(html, {status, headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "same-origin",
    "X-Robots-Tag": "noindex",
  }});
}

async function handle(request, env) {
  const url = new URL(request.url);
  const direct = url.pathname === "/thread";
  const comments = direct || url.pathname === "/comments";
  const read = comments && request.method === "GET";
  if (!direct && request.headers.get("Origin") !== origin) return reply(403);
  if (!read && (request.method !== "POST" || (!comments && url.pathname !== "/event"))) {
    return reply(404);
  }
  const page = url.searchParams.get("page");
  const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if ((read || direct) && (!post.test(page) || !Number.isSafeInteger(before) || before <= 0)) {
    return reply(400);
  }

  const limiter = comments && !read ? env.SUBMISSIONS : env.TRAFFIC;
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await limiter.limit({key})).success) return reply(429, "Please wait a minute before retrying.");
  if (read) return direct ? thread(env, page, before) : reply(200, await approved(env, page, before));

  if (direct) {
    const sameSite = request.headers.get("Origin") === url.origin ||
      request.headers.get("Sec-Fetch-Site") === "same-origin";
    if (!sameSite ||
        !request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) return reply(403);
    const form = await readBody(request, 36000);
    if (!form) return reply(400);
    const fields = Object.fromEntries(new URLSearchParams(form));
    const result = await submit(env, {...fields, page});
    return thread(env, page, before, result.status);
  }

  // A string body uses text/plain and avoids a CORS preflight.
  let data;
  try {
    data = JSON.parse(await readBody(request, comments ? 24000 : 256));
  } catch {
    return reply(400);
  }
  if (typeof data?.page !== "string") return reply(400);
  if (comments) return submit(env, data);
  return count(env, data);
}

async function count(env, {page, event}) {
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
