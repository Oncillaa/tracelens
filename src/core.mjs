/** Pure, dependency-free log transformations. Objects returned by parseLog hold masked data only. */
export const LIMITS = Object.freeze({
  bytes: 5 * 1024 * 1024,
  rows: 20000,
  line: 65536,
  depth: 32,
});
export const MASK = "[redacted]";
export const levels = Object.freeze([
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
  "other",
]);

const sensitive = new Set(
  "authorization proxyAuthorization cookie setCookie password passwd pwd secret secrets apiKey apiSecret passphrase token bearer accessToken refreshToken idToken sessionToken privateKey clientSecret csrfToken xsrfToken email eMailAddress"
    .toLowerCase()
    .split(" "),
);
const normalKey = (key) => key.toLowerCase().replace(/[^a-z0-9]/g, "");
// Separate namespace/path components before normalization. Do not mask an
// unrelated suffix such as "cookie_count" or "authorization_status".
const finalSegment = (key) =>
  normalKey(
    key
      .split(/[.\/\[\]]+/)
      .filter(Boolean)
      .at(-1) ?? key,
  );
const sensitiveHeaders = new Set([
  "authorization",
  "proxyauthorization",
  "cookie",
  "setcookie",
]);
const headerContainer = (key) =>
  ["header", "headers"].includes(finalSegment(key));
const secretKey = (key) => {
  const name = normalKey(key);
  return (
    sensitive.has(name) ||
    sensitiveHeaders.has(finalSegment(key)) ||
    /(?:password|passwd|secret|token|apikey|privatekey)$/.test(name)
  );
};
// When free text looks like a credential assignment, discard the whole suffix rather
// than guessing the end of a cookie/header or a value that contains spaces.
const assignment =
  /(?:^|[^a-z0-9])["']?(?:authorization|proxy[-_ ]?authorization|(?:set[-_ ]?)?cookie|(?:[a-z0-9]{0,32}[-_.])?(?:pass(?:word|wd|phrase)|pwd|(?:access|refresh|session|id|csrf|xsrf)?[-_ ]?token|(?:api|private)[-_ ]?key|(?:client[-_ ]?)?secret|email))["']?\s*[:=]/i;
const bearer = /\b(?:bearer|basic)\s+[^\s,;]+/gi;
const addr = /[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}\b/gi;
export function maskText(s) {
  const m = assignment.exec(s);
  if (m) s = s.slice(0, m.index + m[0].length) + " " + MASK;
  return s.replace(bearer, MASK).replace(addr, MASK);
}
function mask(value, stats, depth = 0, underHeaders = false) {
  if (typeof value === "string") {
    const cleaned = maskText(value);
    if (cleaned !== value) stats.masked++;
    return cleaned;
  }
  if (
    typeof value === "number" &&
    (!Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)))
  )
    throw new RangeError(
      "A numeric value is outside safe precision. Quote long IDs before importing.",
    );
  if (typeof value !== "object" || value === null) return value;
  if (depth >= LIMITS.depth) {
    stats.masked++;
    return "[depth limit]";
  }
  if (Array.isArray(value))
    return value.map((v) => mask(v, stats, depth + 1, underHeaders));
  const result = Object.create(null);
  const entries = Object.entries(value);
  // Some HTTP loggers represent headers as {name, value} entries instead of
  // a map. Classify the pair before processing any fields, regardless of order.
  const sensitivePair =
    underHeaders &&
    entries.some(
      ([key, val]) =>
        normalKey(key) === "name" &&
        typeof val === "string" &&
        secretKey(val.trim()),
    );
  for (const [key, val] of entries) {
    if (secretKey(key) || (sensitivePair && normalKey(key) === "value")) {
      result[key] = MASK;
      stats.masked++;
    } else
      result[key] = mask(
        val,
        stats,
        depth + 1,
        underHeaders || headerContainer(key),
      );
  }
  return result;
}
const isObject = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const scalar = (x) =>
  typeof x === "string" || typeof x === "number" ? String(x) : "";
const aliases = {
  warning: "warn",
  err: "error",
  critical: "fatal",
  panic: "fatal",
  notice: "info",
  information: "info",
  informational: "info",
};
function levelOf(v) {
  if (typeof v === "number")
    return (
      {
        10: "trace",
        20: "debug",
        30: "info",
        40: "warn",
        50: "error",
        60: "fatal",
      }[v] || "other"
    );
  const s = scalar(v).trim().toLowerCase();
  return levels.includes(s)
    ? s
    : Object.hasOwn(aliases, s)
      ? aliases[s]
      : "other";
}
const iso =
  /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:[Zz]|[+-]\d\d:\d\d)$/;
function timestamp(v) {
  if (typeof v === "number" && Number.isFinite(v)) {
    const ms =
      v >= 1000000000 && v < 10000000000
        ? v * 1000
        : v >= 100000000000 && v < 100000000000000
          ? v
          : NaN;
    return Number.isNaN(ms) ? null : Math.floor(ms);
  }
  if (typeof v !== "string" || !iso.test(v)) return null;
  const y = Number(v.slice(0, 4)),
    m = Number(v.slice(5, 7)),
    d = Number(v.slice(8, 10));
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  if (
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ||
    Number(v.slice(11, 13)) > 23
  )
    return null;
  const ms = Date.parse(v.replace(" ", "T"));
  return Number.isFinite(ms) ? ms : null;
}
function makeRecord(value, line, structured, masked) {
  const obj = isObject(value) ? value : null;
  const text = obj
    ? ""
    : typeof value === "string"
      ? value
      : JSON.stringify(value);
  let time, level, source, message;
  if (obj) {
    time = timestamp(obj.timestamp ?? obj.time ?? obj.ts ?? obj["@timestamp"]);
    level = levelOf(obj.level ?? obj.severityText ?? obj.severity);
    source =
      scalar(
        obj.service ??
          obj["service.name"] ??
          obj.source ??
          obj.logger ??
          obj.name,
      ) || "unspecified";
    message = scalar(obj.message ?? obj.msg ?? obj.body) || JSON.stringify(obj);
  } else {
    const ts =
      /^(\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:[Zz]|[+-]\d\d:\d\d))\s*/.exec(
        text,
      );
    time = ts ? timestamp(ts[1]) : null;
    const tail = ts ? text.slice(ts[0].length) : text;
    const prefix =
      /^\s*\[?(trace|debug|info|information|notice|warn(?:ing)?|error|err|fatal|critical|panic)\b\]?[:\s-]*/i.exec(
        tail,
      );
    level = prefix ? levelOf(prefix[1]) : "other";
    source = "unspecified";
    message = (prefix ? tail.slice(prefix[0].length) : tail) || text;
  }
  const exportValue = structured ? value : { message: value };
  return {
    line,
    time,
    level,
    source,
    message,
    value: exportValue,
    masked,
    structured,
    search: JSON.stringify(exportValue).toLowerCase(),
  };
}
/** Blank lines are ignored, but original one-based line numbers are retained. */
export function parseLog(input) {
  if (typeof input !== "string") throw new TypeError("Expected UTF-8 text.");
  if (
    input.length > LIMITS.bytes ||
    new TextEncoder().encode(input).length > LIMITS.bytes
  )
    throw new RangeError("File exceeds the 5 MiB limit.");
  const result = [];
  let start = 0,
    line = 0;
  while (start < input.length) {
    const pos = input.indexOf("\n", start),
      stop = pos === -1 ? input.length : pos;
    line++;
    if (stop - start > LIMITS.line)
      throw new RangeError("Line " + line + " exceeds 65,536 characters.");
    const raw = input.slice(start, stop).trim();
    start = stop + 1;
    if (!raw) continue;
    if (result.length >= LIMITS.rows)
      throw new RangeError("File exceeds 20,000 nonempty lines.");
    let parsed = raw,
      structured = false;
    // Log events are JSON objects/arrays. Isolated scalar lines remain plain text.
    if (raw.startsWith("{") || raw.startsWith("[")) {
      try {
        parsed = JSON.parse(raw);
        structured = true;
      } catch {
        /* retain as text */
      }
    }
    const stats = { masked: 0 };
    const clean = mask(parsed, stats);
    result.push(makeRecord(clean, line, structured, stats.masked));
  }
  return result;
}
export function filterRows(
  rows,
  { query = "", level = "", source = "", from = null, to = null } = {},
) {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!needle || r.search.includes(needle)) &&
      (!level || r.level === level) &&
      (!source || r.source === source) &&
      (from === null || (r.time !== null && r.time >= from)) &&
      (to === null || (r.time !== null && r.time <= to)),
  );
}
export function timeline(rows, wanted = 36) {
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > 120)
    throw new RangeError("Invalid bucket count");
  let lo = Infinity,
    hi = -Infinity,
    unknown = 0;
  for (const { time } of rows) {
    if (time === null) unknown++;
    else {
      lo = Math.min(lo, time);
      hi = Math.max(hi, time);
    }
  }
  if (!Number.isFinite(lo)) return { buckets: [], unknown };
  const width = Math.max(1, Math.ceil((hi - lo + 1) / wanted));
  const count = Math.floor((hi - lo) / width) + 1;
  const buckets = Array.from({ length: count }, (_, i) => ({
    from: lo + i * width,
    to: Math.min(hi, lo + (i + 1) * width - 1),
    total: 0,
    errors: 0,
  }));
  for (const { time, level } of rows)
    if (time !== null) {
      const b = buckets[Math.floor((time - lo) / width)];
      b.total++;
      if (level === "error" || level === "fatal") b.errors++;
    }
  return { buckets, unknown };
}
export function exportRows(rows, selected) {
  return rows
    .filter((r) => selected.has(r.line))
    .map((r) => JSON.stringify(r.value) + "\n")
    .join("");
}
