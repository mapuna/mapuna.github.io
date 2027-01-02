// Quarto supplies the TeX delimiters, equation numbers and cross-references.
// Typeset after Quarto builds the search index so SVG paths stay out of it.
import {globSync, readFileSync, writeFileSync} from "node:fs";
import mathjax from "mathjax";

const mj = await mathjax.init({
  loader: {load: ["input/tex", "output/svg", "a11y/assistive-mml"]},
  svg: {fontCache: "global", displayOverflow: "scroll"},
});
const {adaptor, output} = mj.startup;
const macros = readFileSync("styles/_macros.tex", "utf8");
await mj.tex2svgPromise(macros, {display: false});

async function typeset(html, file) {
  const formula = /<(span|div) class="math (inline|display)">\\[(\[]([\s\S]*?)\\[)\]]<\/\1>/g;
  const chunks = [];
  let start = 0;
  mj.texReset();
  output.fontCache.clearCache();
  for (const match of html.matchAll(formula)) {
    const [source, tag, type, encoded] = match;
    const tex = adaptor.textContent(adaptor.body(adaptor.parse(encoded)));
    const node = await mj.tex2svgPromise(tex, {display: type === "display"});
    const svg = adaptor.outerHTML(node);
    if (svg.includes('data-mml-node="merror"') || svg.includes("<merror")) {
      throw Error(file + ": MathJax could not typeset " + tex);
    }
    chunks.push(html.slice(start, match.index), '<' + tag + ' class="math ' + type + '">',
      svg, '</' + tag + '>');
    start = match.index + source.length;
  }
  if (!start) return html;
  chunks.push(html.slice(start));
  // Share the glyph outlines across equations within this one document.
  const defs = '<svg aria-hidden="true" width="0" height="0" style="position:absolute">' +
    adaptor.outerHTML(output.fontCache.getCache()) + '</svg>';
  return chunks.join("").replace("</head>", () => adaptor.outerHTML(mj.svgStylesheet()) + "</head>")
    .replace("</body>", () => defs + "</body>");
}

// Some Quarto versions access localStorage directly during startup. Fall
// back to page-local preferences when either reads or writes are denied.
const noScript = '<noscript><style>html{scroll-padding-top:5rem}' +
  '.quarto-color-scheme-toggle,#quarto-search,.navbar-toggler{display:none!important}' +
  '.navbar-collapse{display:flex!important}</style></noscript>';
const preferences = '<script>window.blogPreferences = (() => {' +
  'const memory = new Map(); return {' +
  'getItem(k){if(memory.has(k))return memory.get(k);try{return localStorage.getItem(k)}catch{return null}},' +
  'setItem(k,v){try{localStorage.setItem(k,v)}catch{memory.set(k,v)}}' +
  '};})();</script>';
function guardStorage(source) {
  return source.replace(/(?:window\.)?\blocalStorage\.(getItem|setItem)\(/g, "window.blogPreferences.$1(");
}

for (const file of globSync("_site/site_libs/quarto-*/**/*.js")) {
  const source = readFileSync(file, "utf8");
  const guarded = guardStorage(source);
  if (guarded !== source) writeFileSync(file, guarded);
}

const year = new Date().getFullYear();
for (const file of globSync(["_site/*.html", "_site/posts/*/index.html"])) {
  let html = readFileSync(file, "utf8");
  if (html.includes('name="blog-rendered"')) continue;
  html = html.replace("© {year}", `© ${year}`);
  html = html.replace(/<script\b[^>]*\bsrc="[^"]*(?:mathjax|polyfill)[^"]*"[^>]*>\s*<\/script>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, guardStorage)
    .replace("<head>", '<head><meta name="blog-rendered" content="mathjax@4">' + preferences + noScript);
  html = await typeset(html, file);
  if (/<script\b[^>]*\bsrc="https?:/i.test(html)) throw Error(file + " loads an external script");
  if (/<(?:div|span) class="math (?:inline|display)">\\/.test(html)) throw Error(file + " contains unrendered math");
  const post = file.match(/\/posts\/([a-z0-9-]+)\/index\.html$/);
  const api = html.match(/data-api="(https:\/\/[\w.-]+\.workers\.dev)"/);
  if (post && api) {
    const thread = api[1] + "/thread?page=/posts/" + post[1] + "/";
    html = html.replace("</main>", '<noscript><p><a rel="noreferrer" href="' + thread +
      '">Read or leave comments</a></p></noscript></main>');
  }
  writeFileSync(file, html);
}
