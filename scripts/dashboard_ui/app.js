"use strict";
const $ = id => document.getElementById(id);
const token = location.hash.slice(1);
history.replaceState(null, "", "/");
const day = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const format = (d, year = true) => new Date(d).toLocaleDateString("en-US", {
  month:"short", day:"numeric", year:year ? "numeric" : undefined, timeZone:"UTC"
});
const num = n => n.toLocaleString("en-US");
const percent = n => n == null ? "—" : Math.round(n * 100) + "%";
const fields = ["entries","views","visible_60s","reached_end","comments"];
const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
const isPost = r => r.page.startsWith("/posts/");
const el = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
function svg(parent, tag, attrs, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
  node.textContent = text;
  parent.append(node);
  return node;
}
function pressed(btn, value) { btn.setAttribute("aria-pressed", value); }
let range, rows = [], titles = {}, pages = [], daily = [], published = false;
let sort = "views", order = -1, cursors = [], expiry;

async function api(endpoint, data) {
  const result = await fetch("/api/" + endpoint, {
    method:"POST", credentials:"omit", redirect:"error",
    headers:{"Content-Type":"application/json", Authorization:"Bearer " + token},
    body:JSON.stringify(data)
  });
  if (!result.ok) throw Error(result.status === 502 ?
    "Database unavailable. Check Wrangler in the terminal and refresh." :
    "Request refused. Check the session, dates and any other open dashboard tabs.");
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    document.body.replaceChildren(el("p", "Session closed. Start the dashboard again from your terminal."));
  }, 30 * 60 * 1000);
  return result.json();
}

async function load(comments, change) {
  $("notice").className = "";
  $("notice").textContent = change ? "Saving decision…" : "Loading…";
  $("report").hidden = $("queue").hidden = true;
  $("period").hidden = $("export").hidden = comments;
  $("heading").textContent = comments ? "Comments" : "Readership";
  $("subtitle").textContent = comments ? "All dates · Newest first" : "";
  pressed($("analytics"), !comments);
  pressed($("moderation"), comments);
  document.querySelector(".tools").inert = document.querySelector("nav").inert = true;
  try {
    let notice = "";
    if (change) {
      const {changed} = await api("moderate", change);
      notice = !changed ? "Another session already changed this comment." :
        change.action === "approve" ? "Comment published." : "Comment deleted.";
    }
    const data = comments ? await api("comments", {published, before:cursors.at(-1)}) :
      await api("report", range);
    $("source").textContent = data.local ? "Test database" : "Private session";
    $("updated").textContent = "Updated at " + new Date().toISOString().slice(11,19) + " UTC";
    $("notice").textContent = notice;
    if (comments) {
      showComments(data);
      $("queue").hidden = false;
    } else {
      ({rows, titles} = data);
      const scope = $("scope"), prior = scope.value;
      scope.replaceChildren(new Option("All pages",""));
      const groups = Map.groupBy(rows, row => row.page);
      pages = [...new Set([...Object.keys(titles), ...groups.keys()])].map(page => {
        const title = titles[page] || page;
        scope.add(new Option(title,page));
        const group = groups.get(page) || [];
        const item = {page, title};
        for (const key of fields) item[key] = sum(group,key);
        for (const key of ["visible_60s","reached_end"]) {
          item[key] = isPost(item) && item.views ? item[key]/item.views : null;
        }
        return item;
      });
      scope.value = pages.some(p => p.page === prior) ? prior : "";
      $("report").hidden = false;
      render();
    }
  } catch (err) {
    $("notice").className = "error";
    $("notice").textContent = err instanceof TypeError ?
      "Connection lost. Reopen the dashboard from the terminal and check the current data." : err.message;
  } finally {
    document.querySelector(".tools").inert = document.querySelector("nav").inert = false;
  }
}

function selected() { return rows.filter(r => !$("scope").value || r.page === $("scope").value); }
function render() {
  const data = selected(), articles = data.filter(isPost), views = sum(articles,"views");
  $("visits").textContent = num(sum(data,"entries"));
  $("views").textContent = num(sum(data,"views"));
  $("postviews").textContent = num(views);
  $("approved").textContent = num(sum(data,"comments"));
  $("scope").title = $("scope").selectedOptions[0].text;
  $("subtitle").textContent = format(range.start) + " to " + format(range.end) +
    " · UTC · " + $("scope").title;
  for (const [id, key, color] of [["minute","visible_60s","var(--teal)"],["end","reached_end","var(--gold)"]]) {
    const count = sum(articles,key), ratio = views ? count/views : null;
    $(id).replaceChildren();
    const ring = svg($(id),"svg",{viewBox:"0 0 90 90"});
    const circle = {cx:45,cy:45,r:38,"stroke-width":7,fill:"none"};
    svg(ring,"circle",{...circle,stroke:"#edf0eb"});
    if (ratio) svg(ring,"circle",{...circle,stroke:color,pathLength:100,
      "stroke-dasharray":Math.min(100,ratio*100)+" 100",transform:"rotate(-90 45 45)"});
    svg(ring,"text",{x:45,y:51,"text-anchor":"middle"},percent(ratio));
    $(id+"Text").textContent = num(count) + " events / " + num(views) + " post views";
  }
  const days = Map.groupBy(data,r => r.day);
  daily = [];
  for (let t = Date.parse(range.start); t <= Date.parse(range.end); t += day) {
    const group = days.get(iso(t)) || [];
    daily.push({date:iso(t),views:sum(group,"views"),entries:sum(group,"entries")});
  }
  $("cursor").max = daily.length-1;
  $("cursor").value = daily.length-1;
  $("export").disabled = !data.length;
  draw();
  rank();
}

const plot = $("plot"), cursor = $("cursor"), tip = $("tooltip");
function draw() {
  tip.hidden = true;
  const w = plot.clientWidth, h = plot.clientHeight-30;
  if (!w || !daily.length) return;
  const on = key => document.querySelector('[data-key="'+key+'"]').ariaPressed === "true";
  const bars = on("views"), line = on("entries");
  const max = Math.max(1,...daily.map(d=>bars ? d.views : d.entries));
  const unit = max >= 100 ? 10 : max >= 20 ? 5 : 1;
  const step = unit*Math.ceil(max/(4*unit)), top = step*Math.ceil(max/step);
  const dx = (w-38)/daily.length, x = i => 36+dx*(i+.5), y = n => h-(h-12)*n/top;
  plot.replaceChildren();
  for (let n=0; n<=top; n+=step) {
    svg(plot,"line",{x1:36,x2:w,y1:y(n),y2:y(n),stroke:"#e2e8e3"});
    svg(plot,"text",{x:28,y:y(n)+4,"text-anchor":"end"},String(n));
  }
  const labels = Math.min(daily.length,Math.max(2,Math.floor(w/85)));
  for (let n=0; n<labels; n++) {
    const i = Math.round(n*(daily.length-1)/Math.max(1,labels-1));
    svg(plot,"text",{x:Math.min(w-22,Math.max(36,x(i))),y:h+22,"text-anchor":"middle"},format(daily[i].date,false));
  }
  if (bars) {
    const width = Math.min(42, dx*.67);
    daily.forEach((d,i)=>svg(plot,"rect",{x:x(i)-width/2,y:y(d.views),width,
      height:h-y(d.views),fill:"#42a18f",rx:Math.min(3,width/4)}));
  }
  if (line) {
    svg(plot,"polyline",{points:daily.map((d,i)=>x(i)+","+y(d.entries)).join(" "),stroke:"var(--gold)","stroke-width":2});
    daily.forEach((d,i)=>{
      if (daily.length===1 || (d.entries && dx>6)) svg(plot,"circle",{cx:x(i),cy:y(d.entries),r:3.6,fill:"var(--gold)",stroke:"white"});
    });
  }
  $("chart-help").textContent = daily.some(d=>d.views) ? "Hover or use arrow keys to inspect a day." : "No views recorded in this period.";
  const marker = svg(plot,"line",{y1:6,y2:h,stroke:"var(--pine)","stroke-dasharray":"3 4",visibility:"hidden"});
  function inspect() {
    const i = +cursor.value, d = daily[i];
    tip.textContent = format(d.date)+"\n"+num(d.views)+" page views\n"+num(d.entries)+" visits";
    cursor.setAttribute("aria-valuetext",tip.textContent);
    tip.hidden = false;
    tip.style.left = Math.max(0,Math.min(x(i)+9,w-tip.offsetWidth))+"px";
    marker.setAttribute("x1",x(i));
    marker.setAttribute("x2",x(i));
    marker.setAttribute("visibility","visible");
  }
  cursor.oninput = cursor.onfocus = inspect;
  cursor.onpointermove = event => {
    cursor.value = Math.floor((event.clientX-cursor.getBoundingClientRect().left)/dx);
    inspect();
  };
  cursor.onblur = cursor.onpointerleave = () => { tip.hidden=true; marker.setAttribute("visibility","hidden"); };
}
new ResizeObserver(draw).observe(plot);
for (const button of document.querySelectorAll("#series button")) button.onclick = () => {
  const active = button.ariaPressed === "true";
  if (active && document.querySelectorAll('#series [aria-pressed=true]').length===1) return;
  pressed(button,!active);
  draw();
};

function rank() {
  const body = $("ranking"), peak = Math.max(1,...pages.map(p=>p.views));
  body.replaceChildren();
  for (const b of document.querySelectorAll("th button")) {
    b.parentElement.setAttribute("aria-sort", b.dataset.sort===sort ? (order>0?"ascending":"descending"):"none");
  }
  pages.sort((a,b)=>a[sort]==null && b[sort]!=null ? 1 : b[sort]==null && a[sort]!=null ? -1 :
    order*(sort==="title" ? a.title.localeCompare(b.title) : a[sort]-b[sort]));
  const find = $("find").value.toLowerCase().trim();
  for (const item of pages) {
    if (!(item.title+" "+item.page).toLowerCase().includes(find)) continue;
    const tr = body.insertRow(), link = el("button",item.title);
    tr.classList.toggle("selected",item.page===$("scope").value);
    link.className="page";
    link.title=item.page;
    link.onclick=()=>{
      $("scope").value = item.page===$("scope").value ? "" : item.page;
      render();
      window.scrollTo(0,0);
      $("scope").focus({preventScroll:true});
    };
    tr.insertCell().append(link);
    for (const key of fields) {
      const cell = tr.insertCell();
      if (key==="views") {
        const bar = svg(cell,"svg",{class:"bar",viewBox:"0 0 62 6"});
        svg(bar,"rect",{width:62,height:6,fill:"#edf0eb",rx:3});
        svg(bar,"rect",{width:62*item.views/peak,height:6,fill:"var(--teal)",rx:3});
      }
      cell.append(["visible_60s","reached_end"].includes(key)?percent(item[key]):num(item[key]));
    }
  }
  if (!body.children.length) {
    const cell=body.insertRow().insertCell();
    cell.colSpan=6;
    cell.textContent="No matching pages.";
  }
}
$("find").oninput=rank;
$("scope").onchange=render;
for (const b of document.querySelectorAll("th button")) b.onclick=()=>{
  order = sort===b.dataset.sort ? -order : b.dataset.sort==="title" ? 1 : -1;
  sort = b.dataset.sort;
  rank();
};

function period(days, start, end) {
  range = days ? {start:iso(Date.now()-(days-1)*day),end:iso(Date.now())} : {start,end};
  for (const b of $("period").children) pressed(b,days ? +b.dataset.days===days : b.id==="custom");
  load(false);
}
for (const b of document.querySelectorAll("[data-days]")) b.onclick=()=>period(+b.dataset.days);
$("custom").onclick=()=>{
  $("from").max=$("to").max=iso(Date.now());
  $("from").value=range.start;
  $("to").value=range.end;
  $("date-error").textContent="";
  $("dates").showModal();
};
$("apply").onclick=()=>{
  const start=$("from").value,end=$("to").value;
  if (!$("from").checkValidity() || !$("to").checkValidity() || start>end || Date.parse(end)-Date.parse(start)>=366*day) {
    $("date-error").textContent="Choose a valid range ending today or earlier.";
    return;
  }
  $("dates").close();
  period(null,start,end);
};
document.querySelector("[data-close]").onclick=()=>$("dates").close();
$("export").onclick=()=>{
  const keys=["day","page",...fields];
  const csv=[keys.join(","),...selected().map(row=>keys.map(k=>row[k]).join(","))];
  const link=el("a","");
  link.download="readership-"+range.start+"-to-"+range.end+".csv";
  link.href=URL.createObjectURL(new Blob([csv.join("\r\n")],{type:"text/csv"}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};

function showComments({items,more}) {
  const list=$("comments");
  list.replaceChildren();
  pressed($("state").children[0],!published);
  pressed($("state").children[1],published);
  $("pager").hidden=!more && !cursors.length;
  $("newer").disabled=!cursors.length;
  $("older").disabled=!more;
  $("older").onclick=()=>{cursors.push(items.at(-1).id);load(true);};
  if (!items.length) {
    const empty=el("div","");
    empty.className="panel empty";
    empty.append(el("h2",published?"No Published Comments":"No Pending Comments"));
    list.append(empty);
  }
  for (const c of items) {
    const article=el("article",""),actions=el("div","");
    article.className="panel";
    article.append(el("strong",c.author),el("small",(titles[c.page]||c.page)+" · "+c.created+" UTC"),el("p",c.body));
    actions.className="actions";
    for (const action of published?["delete"]:["delete","approve"]) {
      const approve=action==="approve", button=el("button",approve?"Approve":"Delete");
      button.className=approve?"primary":"remove";
      button.onclick=()=>{
        const question=approve?"Publish this comment on the blog?":"Permanently delete this comment?";
        if (confirm(question+"\n\n"+c.author+" · "+c.page)) load(true,{id:c.id,action,published});
      };
      actions.append(button);
    }
    article.append(actions);
    list.append(article);
  }
}

$("newer").onclick=()=>{cursors.pop();load(true);};
[...$("state").children].forEach((b,i)=>b.onclick=()=>{published=!!i;cursors=[];load(true);});
$("analytics").onclick=()=>load(false);
$("moderation").onclick=()=>load(true);
$("refresh").onclick=()=>load($("moderation").ariaPressed==="true");
if (token) period(30);
else {
  document.querySelector("main").inert = document.querySelector("nav").inert = true;
  $("notice").textContent="Open the private link printed in your terminal to start a session.";
}
