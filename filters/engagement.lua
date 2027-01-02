-- Local renders without a Worker URL omit the script entirely.
function Meta(meta)
  local api = os.getenv("BLOG_WORKER_URL") or ""
  if api == "" then return meta end
  if not api:match("^https://[%w%-]+%.[%w%-]+%.workers%.dev$") then
    error("Set BLOG_WORKER_URL to the https://...workers.dev origin")
  end
  if meta.draft == true or (meta.draft and pandoc.utils.stringify(meta.draft) == "true") then
    return meta
  end
  quarto.doc.add_html_dependency({
    name = "engagement",
    version = "1.0.0",
    head = string.format(
      '<script defer src="/engagement.js" data-api="%s"></script>', api),
  })
  return meta
end
