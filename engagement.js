(() => {
  "use strict";
  if (location.origin !== "https://mapuna.github.io") return;

  const {api, sitekey} = document.currentScript.dataset;
  const main = document.querySelector("main.content");
  const page = location.pathname.replace(/\/index\.html$/, "/");
  const post = /^\/posts\/[a-z0-9-]+\/$/.test(page);
  if (!main || (!post && page !== "/" && page !== "/about.html")) return;

  function request(path, options = {}) {
    return fetch(api + path, {
      credentials: "omit", referrerPolicy: "no-referrer", ...options,
    });
  }

  function measure(end) {
    if (navigator.globalPrivacyControl || navigator.doNotTrack === "1") return;
    function count(event) {
      request("/event", {
        method: "POST", body: JSON.stringify({page, event}), keepalive: true,
      }).catch(() => {}); // Analytics failures must not interfere with reading.
    }

    let event = "view";
    try {
      const last = Number(sessionStorage.getItem("blog-last-view"));
      if (Date.now() - last >= 30 * 60 * 1000) event = "visit";
      sessionStorage.setItem("blog-last-view", String(Date.now()));
    } catch {
      // With storage blocked we can only count page views.
      event = "view";
    }
    count(event);
    if (!post) return;

    let remaining = 60000;
    let start, timer;
    function visibility() {
      if (document.hidden) {
        clearTimeout(timer);
        remaining -= performance.now() - start;
      } else {
        start = performance.now();
        timer = setTimeout(() => {
          count("minute");
          document.removeEventListener("visibilitychange", visibility);
        }, remaining);
      }
    }
    document.addEventListener("visibilitychange", visibility);
    visibility();

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        count("end");
      }
    });
    observer.observe(end);
  }

  function comments() {
    const section = document.createElement("section");
    section.id = "comments";
    section.className = "mt-5 tex2jax_ignore mathjax_ignore";
    section.setAttribute("aria-labelledby", "comments-heading");
    section.innerHTML = `
      <h2 id="comments-heading">Comments</h2>
      <details>
        <summary class="text-body">Leave a comment</summary>
        <form class="mt-3" method="post">
          <div class="mb-3">I review each comment before it appears here. Your name
            or pseudonym and comment will be public if I approve it. Use plain text.
            <a href="/about.html#privacy">Privacy</a></div>
          <label for="comment-author">Name or pseudonym</label>
          <input class="form-control bg-transparent text-body border-secondary mb-3"
            id="comment-author" name="author" maxlength="60" required>
          <label for="comment-body">Comment (up to 3,000 characters)</label>
          <textarea class="form-control bg-transparent text-body border-secondary mb-3"
            id="comment-body" name="body" rows="4"
            maxlength="3000" required></textarea>
          <label hidden>Leave blank <input name="website" tabindex="-1" autocomplete="off"></label>
          <div id="comment-check"></div>
          <button class="btn btn-primary mt-2" type="submit" disabled>Submit for review</button>
          <div class="mt-2" role="status"></div>
        </form>
      </details>
      <div id="comment-list"></div>
      <div class="mt-3" role="status" id="comment-status"></div>
      <button type="button" class="btn btn-link px-0" hidden>Older comments</button>`;
    main.append(section);

    const list = section.querySelector("#comment-list");
    const status = section.querySelector("#comment-status");
    const more = section.querySelector("button[type=button]");
    let before = "";
    async function load() {
      more.disabled = true;
      status.textContent = "Loading comments…";
      try {
        const response = await request("/comments?page=" + encodeURIComponent(page) + before);
        if (!response.ok) throw new Error();
        const result = await response.json();
        for (const item of result.items) {
          const article = document.createElement("article");
          article.className = "border-top mt-3 pt-3 text-break";
          const name = document.createElement("strong");
          name.textContent = item.author;
          const body = document.createElement("div");
          body.style.whiteSpace = "pre-wrap";
          body.textContent = item.body;
          article.append(name, " · " + item.created.slice(0, 10), body);
          list.append(article);
          before = "&before=" + item.id;
        }
        status.textContent = list.children.length ? "" : "No comments yet.";
        more.textContent = "Older comments";
        more.hidden = !result.more;
      } catch {
        status.textContent = "Comments couldn’t load.";
        more.textContent = "Try again";
        more.hidden = false;
      }
      more.disabled = false;
    }
    more.onclick = load;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        load();
      }
    }, {rootMargin: "400px"});
    observer.observe(section);

    const form = section.querySelector("form");
    const submit = form.querySelector("button");
    const message = form.querySelector("[role=status]");
    let widget, token;
    section.querySelector("details").addEventListener("toggle", () => {
      message.textContent = "Checking for spam…";
      const script = document.createElement("script");
      script.referrerPolicy = "no-referrer";
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.onerror = () => {
        message.textContent = "The spam check couldn’t load. Allow Cloudflare Turnstile and reload the page.";
      };
      script.onload = () => {
        widget = window.turnstile.render("#comment-check", {
          sitekey, action: "comment", size: form.clientWidth < 300 ? "compact" : "flexible",
          theme: document.body.classList.contains("quarto-dark") ? "dark" : "light",
          callback(value) {
            token = value;
            submit.disabled = false;
            if (message.textContent === "Checking for spam…") message.textContent = "";
          },
          "expired-callback"() { submit.disabled = true; },
          "error-callback"() {
            submit.disabled = true;
            message.textContent = "The spam check failed. Please reload the page and try again.";
          },
        });
      };
      document.head.append(script);
    }, {once: true});

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const fields = Object.fromEntries(new FormData(form));
      if (!fields.author.trim() || !fields.body.trim()) {
        message.textContent = "Please enter a name and a comment.";
        return;
      }
      submit.disabled = true;
      message.textContent = "Sending…";
      try {
        const response = await request("/comments", {
          method: "POST", body: JSON.stringify({...fields, page, token}),
        });
        if (response.status === 202) {
          form.reset();
          message.textContent = "Thank you. Your comment is awaiting review.";
        } else if (response.status === 429) {
          message.textContent = "Too many submissions. Please wait a minute and try again.";
        } else {
          throw new Error();
        }
      } catch {
        message.textContent = "Submission failed. Please try again.";
      }
      window.turnstile.reset(widget);
    };
    return section.querySelector("h2");
  }

  const heading = post && comments();
  const start = () => measure(main.querySelector(".post-nav") || heading);
  if (document.hidden) document.addEventListener("visibilitychange", start, {once: true});
  else start();
})();
