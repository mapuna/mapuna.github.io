-- Both values are public. Local renders without them omit the script entirely.
function Meta(meta)
  local api = os.getenv("BLOG_WORKER_URL") or ""
  local key = os.getenv("TURNSTILE_SITE_KEY") or ""
  if api == "" and key == "" then return meta end
  if not api:match("^https://[%w%-]+%.[%w%-]+%.workers%.dev$") or
     not key:match("^[%w_%-]+$") then
    error("Set BLOG_WORKER_URL to the https://...workers.dev origin and TURNSTILE_SITE_KEY to the public widget key")
  end
  if meta.draft == true or (meta.draft and pandoc.utils.stringify(meta.draft) == "true") then
    return meta
  end
  quarto.doc.add_html_dependency({
    name = "engagement",
    version = "1.0.0",
    head = string.format(
      '<script defer src="/engagement.js" data-api="%s" data-sitekey="%s"></script>',
      api, key),
  })
  return meta
end
