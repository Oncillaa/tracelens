import {
  parseLog,
  filterRows,
  timeline,
  exportRows,
  levels,
  LIMITS,
} from "./core.mjs";
import { demoText } from "./demo.mjs";
const $ = (id) => document.getElementById(id);
function el(tag, cls = "", text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
const fmt = (n) => n.toLocaleString("en-US"),
  iso = (t) => (t === null ? "No timestamp" : new Date(t).toISOString());
const pageSize = 50;
let rows = [],
  page = 0,
  picked = new Set(),
  focus = null,
  range = null,
  current = [],
  version = 0,
  searchTimer;
for (const l of levels) $("level").add(new Option(l.toUpperCase(), l));
$("back-to-stream").onclick = () => {
  const active = $("rows").querySelector(".active .rec");
  if (active) {
    active.focus({preventScroll:true});
    active.scrollIntoView({block:"center"});
  } else $("search").focus();
};
function note(s) {
  $("notice").hidden = !s;
  $("notice").textContent = s;
}
function load(text, name, demo = false) {
  const next = parseLog(text);
  rows = next;
  picked.clear();
  page = 0;
  range = null;
  focus = next.find((r) => r.level === "error")?.line ?? next[0]?.line ?? null;
  $("filename").textContent = name;
  $("sample-tag").hidden = !demo;
  $("search").value = "";
  $("level").value = "";
  const services = [...new Set(rows.map((r) => r.source))].sort();
  $("source").replaceChildren(new Option("All services", ""));
  for (const s of services.slice(0, 200)) $("source").add(new Option(s, s));
  $("count").textContent = fmt(rows.length);
  $("errors").textContent = fmt(
    rows.filter((r) => ["error", "fatal"].includes(r.level)).length,
  );
  $("sources").textContent = fmt(
    services.filter((s) => s !== "unspecified").length,
  );
  $("masked").textContent = fmt(rows.reduce((n, r) => n + r.masked, 0));
  note(
    !rows.length
      ? "Workspace is empty. Open a file, paste lines or load the demo."
      : services.length > 200
        ? "Service menu shows the first 200 names. Search covers all records."
        : "",
  );
  render();
}
function chart(rows) {
  const { buckets, unknown } = timeline(rows),
    host = $("chart");
  host.replaceChildren();
  $("span").textContent =
    fmt(rows.length - unknown) +
    " timestamped" +
    (unknown ? " · " + fmt(unknown) + " undated" : "");
  $("unzoom").hidden = !range;
  $("axis-start").textContent = buckets.length
    ? iso(buckets[0].from).slice(0, 19).replace("T", " ") + "Z"
    : "";
  $("axis-end").textContent = buckets.length
    ? iso(buckets.at(-1).to).slice(0, 19).replace("T", " ") + "Z"
    : "";
  if (!buckets.length) {
    host.append(
      el("span", "empty-chart", "No timestamped events in this view."),
    );
    return;
  }
  const top = Math.max(...buckets.map((b) => b.total)),
    ns = "http://www.w3.org/2000/svg";
  for (const b of buckets) {
    const btn = el(
      "button",
      "bucket" + (range?.from === b.from ? " active" : ""),
    );
    btn.title =
      iso(b.from) +
      " – " +
      iso(b.to) +
      " · " +
      b.total +
      " events, " +
      b.errors +
      " errors";
    btn.setAttribute("aria-label", btn.title);
    btn.disabled = !b.total;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 30 50");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const rect = document.createElementNS(ns, "rect");
    const h = b.total ? Math.max(3, Math.round((49 * b.total) / top)) : 1;
    for (const [k, v] of Object.entries({
      x: 0,
      y: 50 - h,
      width: 30,
      height: h,
      rx: 1,
      fill: b.errors ? "#eda490" : b.total ? "#59a5fa" : "#354357",
    }))
      rect.setAttribute(k, v);
    svg.append(rect);
    btn.append(svg);
    btn.onclick = () => {
      range = range?.from === b.from ? null : { from: b.from, to: b.to };
      page = 0;
      render();
    };
    host.append(btn);
  }
}
function details(r) {
  const host = $("details");
  host.replaceChildren();
  $("line").textContent = r ? "LINE " + r.line : "";
  if (!r) {
    host.append(
      el("p", "empty", "Choose a record to inspect its masked fields."),
    );
    return;
  }
  host.append(
    el("span", "badge " + r.level, r.level),
    el("h3", "detail-title", r.message.slice(0, 400)),
    el("div", "detail-source", r.source + " · " + iso(r.time)),
    el("pre", "json", JSON.stringify(r.value, null, 2)),
  );
}
function checks() {
  const n = current.filter((r) => picked.has(r.line)).length;
  $("select-page").checked = current.length > 0 && n === current.length;
  $("select-page").indeterminate = n > 0 && n < current.length;
  $("select-page").disabled = !current.length;
  $("selection").textContent = fmt(picked.size) + " selected";
  $("export").disabled = !picked.size;
  $("deselect").disabled = !picked.size;
}
function render() {
  const base = filterRows(rows, {
    query: $("search").value,
    level: $("level").value,
    source: $("source").value,
  });
  chart(base);
  const hits = range ? filterRows(base, range) : base,
    pages = Math.max(1, Math.ceil(hits.length / pageSize));
  page = Math.max(0, Math.min(page, pages - 1));
  current = hits.slice(page * pageSize, (page + 1) * pageSize);
  if (!current.some((r) => r.line === focus)) focus = current[0]?.line ?? null;
  $("matched").textContent = fmt(hits.length) + " / " + fmt(rows.length);
  $("page").textContent = "Page " + (page + 1) + " / " + pages;
  $("prev").disabled = page === 0;
  $("next").disabled = page === pages - 1;
  const host = $("rows");
  host.replaceChildren();
  if (!current.length)
    host.append(
      el(
        "p",
        "empty",
        "No matching events. Try another filter or load a file.",
      ),
    );
  for (const r of current) {
    const row = el("div", "row" + (focus === r.line ? " active" : "")),
      stamp = el("div", "stamp"),
      check = el("input");
    check.type = "checkbox";
    check.checked = picked.has(r.line);
    check.setAttribute("aria-label", "Select line " + r.line);
    check.onchange = () => {
      if (check.checked) picked.add(r.line);
      else picked.delete(r.line);
      checks();
    };
    const time = el(
      "span",
      "",
      r.time === null ? "—" : iso(r.time).slice(11, 19),
    );
    time.title = iso(r.time);
    stamp.append(check, time);
    const b = el("button", "rec");
    b.setAttribute(
      "aria-label",
      "Inspect line " +
        r.line +
        ": " +
        r.level +
        ", " +
        r.message.slice(0, 100),
    );
    b.setAttribute("aria-current", String(focus === r.line));
    b.append(
      el("span", "badge " + r.level, r.level),
      el("span", "ellipsis", r.message.slice(0, 300)),
    );
    b.onclick = () => {
      focus = r.line;
      for (const old of host.querySelectorAll(".active")) {
        old.classList.remove("active");
        old.querySelector(".rec").setAttribute("aria-current", "false");
      }
      row.classList.add("active");
      b.setAttribute("aria-current", "true");
      details(r);
      if (matchMedia("(max-width:680px)").matches)
        document.querySelector(".inspector").scrollIntoView({ block: "start" });
    };
    row.append(stamp, b);
    host.append(row);
  }
  details(current.find((r) => r.line === focus));
  checks();
}
async function file(f) {
  if (!f) return;
  const ticket = ++version;
  try {
    if (f.size > LIMITS.bytes) throw new Error("File exceeds the 5 MiB limit.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await f.arrayBuffer(),
    );
    if (ticket === version) load(text, f.name);
  } catch (e) {
    if (ticket === version)
      note(
        "Could not open file. " +
          (e instanceof TypeError ? "Use a UTF-8 text file." : e.message),
      );
  }
}
$("open").onclick = () => $("file").click();
$("file").onchange = () => {
  file($("file").files[0]);
  $("file").value = "";
};
$("paste").onclick = () => {
  $("dialog").showModal();
  $("pasted").focus();
};
$("dialog").addEventListener("close", () => {
  $("pasted").value = "";
});
$("inspect").onclick = () => {
  try {
    ++version;
    load($("pasted").value, "Pasted log");
    $("dialog").close();
  } catch (e) {
    $("dialog").close();
    note("Could not inspect text. " + e.message);
  }
};
$("demo").onclick = () => {
  ++version;
  load(demoText, "rollout.jsonl", true);
};
$("clear").onclick = () => {
  ++version;
  load("", "No file loaded");
};
$("select-page").onchange = () => {
  for (const r of current) {
    if ($("select-page").checked) picked.add(r.line);
    else picked.delete(r.line);
  }
  render();
};
$("deselect").onclick = () => {
  picked.clear();
  render();
};
$("prev").onclick = () => {
  page--;
  render();
};
$("next").onclick = () => {
  page++;
  render();
};
$("unzoom").onclick = () => {
  range = null;
  page = 0;
  render();
};
function filterChange() {
  range = null;
  page = 0;
  render();
}
$("search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(filterChange, 100);
};
$("level").onchange = $("source").onchange = filterChange;
$("export").onclick = () => {
  const text = exportRows(rows, picked);
  if (!text) return;
  const url = URL.createObjectURL(
      new Blob([text], { type: "application/x-ndjson" }),
    ),
    a = el("a");
  a.href = url;
  a.download = "tracelens-selection.jsonl";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer.types.includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("drag");
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove("drag");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("drag");
  if (e.dataTransfer.files.length > 1) {
    note("Open one file at a time.");
    return;
  }
  file(e.dataTransfer.files[0]);
});
load(demoText, "rollout.jsonl", true);
