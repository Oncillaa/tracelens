import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseLog,
  maskText,
  exportRows,
  filterRows,
  timeline,
  MASK,
  LIMITS,
} from "../src/core.mjs";
import { demoText } from "../src/demo.mjs";

test("sample matches the checked-in fixture and describes the synthetic incident", async () => {
  assert.equal(
    await readFile(
      new URL("../examples/rollout.jsonl", import.meta.url),
      "utf8",
    ),
    demoText,
  );
  const rows = parseLog(demoText);
  assert.equal(rows.length, 20);
  assert.equal(filterRows(rows, { level: "error" }).length, 3);
  assert.equal(
    rows.reduce((n, r) => n + r.masked, 0),
    2,
  );
});
test("mixed JSONL and raw lines preserve source line numbers and CRLF boundaries", () => {
  const rows = parseLog(
    '\ufeff{"msg":"one","level":40}\r\n\r\n2026-02-18T14:00:00Z [ERROR] failed\r\n{broken\n',
  );
  assert.deepEqual(
    rows.map((r) => [r.line, r.level, r.structured]),
    [
      [1, "warn", true],
      [3, "error", false],
      [4, "other", false],
    ],
  );
  assert.equal(rows[1].message, "failed");
  assert.equal(rows[1].time, Date.UTC(2026, 1, 18, 14));
});
test("masking happens before values become searchable, visible or exportable", () => {
  const secret = "FAKE-SAMPLE-ONLY";
  const [r] = parseLog(
    JSON.stringify({
      msg: "ready",
      nested: [{ sessionToken: secret, "X-API-Key": secret }],
      REQ: { "Set-Cookie": secret },
      email: "demo@example.invalid",
    }),
  );
  assert.equal(r.masked, 4);
  assert.ok(!JSON.stringify(r).includes(secret));
  assert.ok(!r.search.includes("example.invalid"));
  assert.ok(!exportRows([r], new Set([1])).includes(secret));
});
test("plain text truncates the suffix after the first credential and masks email/bearer", () => {
  assert.equal(
    maskText("WARN authorization: Scheme text with spaces"),
    "WARN authorization: " + MASK,
  );
  assert.equal(
    maskText('INFO password="two words" following text'),
    "INFO password= " + MASK,
  );
  assert.equal(
    maskText("hello demo@example.invalid; Bearer demoonly token"),
    "hello " + MASK + "; " + MASK + " token",
  );
  assert.equal(maskText("INFO tokenization ready"), "INFO tokenization ready");
});
test("JSON key names remain inert and prototype keys cannot masquerade as severity", () => {
  const [r] = parseLog(
    '{"__proto__":{"sample":"value"},"level":"constructor","message":"<span>only text</span>"}',
  );
  assert.equal(Object.getPrototypeOf(r.value), null);
  assert.equal(r.value.__proto__.sample, "value");
  assert.equal({}.sample, undefined);
  assert.equal(r.level, "other");
  assert.equal(r.message, "<span>only text</span>");
});
test("filter combines literal case-insensitive search, level, service and UTC range", () => {
  const rows = parseLog(demoText),
    r = filterRows(rows, {
      query: "DEADLINE",
      level: "error",
      source: "cache",
    });
  assert.equal(r.length, 1);
  assert.equal(filterRows(rows, { from: r[0].time, to: r[0].time }).length, 1);
  assert.equal(filterRows(rows, { query: ".*" }).length, 0);
  assert.equal(filterRows(parseLog("no timestamp"), { from: 0 }).length, 0);
});
test("timeline includes both endpoints without double counting; excludes undated lines", () => {
  const rows = [
    { time: 1000, level: "info" },
    { time: 1001, level: "error" },
    { time: 1003, level: "fatal" },
    { time: null, level: "info" },
  ];
  assert.deepEqual(timeline(rows, 2), {
    buckets: [
      { from: 1000, to: 1001, total: 2, errors: 1 },
      { from: 1002, to: 1003, total: 1, errors: 1 },
    ],
    unknown: 1,
  });
  assert.deepEqual(timeline(rows.slice(-1)), { buckets: [], unknown: 1 });
  assert.equal(timeline(rows.slice(0, 1)).buckets.length, 1);
  assert.throws(() => timeline([], 0), RangeError);
});
test("selected export is original-order valid JSONL, even with raw or array lines", () => {
  const rows = parseLog(
    'INFO start\n[{"password":"fake"}]\n{"message":"ready"}',
  );
  const out = exportRows(rows, new Set([3, 1, 2, 99]))
    .trimEnd()
    .split("\n")
    .map((s) => JSON.parse(s));
  assert.deepEqual(out, [
    { message: "INFO start" },
    [{ password: MASK }],
    { message: "ready" },
  ]);
  assert.equal(exportRows(rows, new Set()), "");
});
test("timezone offsets, unix seconds/milliseconds and invalid dates are distinguished", () => {
  const times = [
    "2024-02-29T11:00:00+02:00",
    1709197200,
    1709197200000,
    "2026-02-31T12:00:00Z",
    "2026-01-01T10:00:00",
    "bad",
  ];
  const rows = parseLog(
    times
      .map((timestamp) => JSON.stringify({ timestamp, msg: "x" }))
      .join("\n"),
  );
  assert.deepEqual(
    rows.map((r) => r.time),
    [Date.UTC(2024, 1, 29, 9), 1709197200000, 1709197200000, null, null, null],
  );
});
test("bounded input rejects excessive bytes, lines, and overlong rows rather than silently truncating", () => {
  assert.throws(() => parseLog("ü".repeat(3 * 1024 * 1024)), /MiB/);
  assert.throws(() => parseLog("x".repeat(LIMITS.line + 1)), /65,536/);
  assert.throws(() => parseLog("x\n".repeat(LIMITS.rows + 1)), /20,000/);
  assert.deepEqual(parseLog("  \n\r\n"), []);
});
test("nested payload limit masks deep content, no unsafe numeric ID is rounded silently", () => {
  const raw = "[".repeat(500) + '"unreachable"' + "]".repeat(500);
  assert.match(JSON.stringify(parseLog(raw)), /depth limit/);
  assert.ok(!JSON.stringify(parseLog(raw)).includes("unreachable"));
  assert.throws(() => parseLog('{"id":99999999999999999999}'), /precision/);
  assert.throws(() => parseLog('{"count":1e500}'), /precision/);
});
test("flattened HTTP header paths mask exact sensitive final segments without masking metadata counters", () => {
  const row = {
    "http.request.header.cookie": ["session=SYNTHETIC_COOKIE_VALUE"],
    "request.headers.authorization": "Digest SYNTHETIC_DIGEST_VALUE",
    "request/headers/Proxy-Authorization": "Negotiate SYNTHETIC_PROXY_VALUE",
    "http.response.headers[Set-Cookie]": { value: "SYNTHETIC_RESPONSE_COOKIE" },
    "request.headers.cookie_count": 3,
    "request.headers.authorization_status": "ok",
  };
  const rows = parseLog(JSON.stringify(row));
  assert.equal(rows[0].masked, 4);
  for (const key of Object.keys(row).slice(0, 4))
    assert.equal(rows[0].value[key], MASK);
  assert.equal(rows[0].value["request.headers.cookie_count"], 3);
  assert.equal(rows[0].value["request.headers.authorization_status"], "ok");
  assert.doesNotMatch(JSON.stringify(rows), /synthetic/i);
  assert.doesNotMatch(exportRows(rows, new Set([1])), /synthetic/i);
  assert.deepEqual(filterRows(rows, { query: "SYNTHETIC_" }), []);
});
test("HTTP header-name/value pairs redact values before search/export, including arrays and reversed field order", () => {
  const row = {
    headers: [
      { name: "Cookie", value: "session=SYNTHETIC_LIST_COOKIE" },
      { Value: ["Digest SYNTHETIC_LIST_AUTH"], Name: "AUTHORIZATION" },
      { name: "X-Api-Key", value: "SYNTHETIC_LIST_API" },
      { name: "Content-Type", value: "application/json" },
    ],
    "http.response.headers": [
      { name: "Set-Cookie", value: "SYNTHETIC_LIST_RESPONSE" },
    ],
    metadata: { name: "Cookie", value: "example label" },
  };
  const rows = parseLog(JSON.stringify(row));
  const [rec] = rows;
  assert.equal(rec.masked, 4);
  assert.equal(rec.value.headers[0].value, MASK);
  assert.equal(rec.value.headers[1].Value, MASK);
  assert.equal(rec.value.headers[2].value, MASK);
  assert.equal(rec.value.headers[3].value, "application/json");
  assert.equal(rec.value["http.response.headers"][0].value, MASK);
  assert.equal(rec.value.metadata.value, "example label");
  assert.doesNotMatch(JSON.stringify(rec), /synthetic/i);
  assert.doesNotMatch(exportRows(rows, new Set([1])), /synthetic/i);
  assert.equal(filterRows(rows, { query: "SYNTHETIC_" }).length, 0);
});
