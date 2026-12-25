![TraceLens — Oncilla Digital Archive, illustrative cover](docs/brand/cover.jpg)

**[Live browser app](https://oncillaa.github.io/tracelens/index.html)** · **[Download release v1.0.0](https://github.com/Oncillaa/tracelens/releases/tag/v1.0.0)** · [CI tests](https://github.com/Oncillaa/tracelens/actions/workflows/test.yml)

# TraceLens

Trace a small incident in a local log file without uploading it. Drop a JSONL or text file, narrow the timeline to the failure, then export only the lines you checked. No API key, account, model, build, or npm install.

[Русское описание](README.ru.md) · [Synthetic example](examples/rollout.jsonl)

![TraceLens in a real Chromium session, loaded with the synthetic rollout](docs/workbench.png)

**Screenshots:** [Filtered investigation and selected export (desktop)](docs/investigation.png) · [Mobile investigation](docs/mobile.png). These are actual runs with the bundled synthetic data, not design mockups.

## Run

Requires Node.js 20+ and a recent browser.

```sh
node server.mjs
```

Open **http://127.0.0.1:4173**. The server binds to loopback only and serves a fixed list of UI files. It does not accept log uploads; the browser reads your chosen file directly. Stop with Ctrl+C. Offline use works while the local server is running.

## Try a one-minute investigation

1. The welcome dataset is a fictional rollout with 20 events. The activity chart shows a burst of errors around **14:32:37 UTC**.
2. Select **ERROR** under the level filter. Three events remain. Open the **cache** event and inspect its fields.
3. Tick the event, return to **All levels**, and search for `replica promoted`. Tick the recovery event. Selection survives filter and page changes. On a narrow screen, tapping an event opens its Record panel; use **← Events** to return to the focused event.
4. Choose **Export JSONL**. The output contains those two masked events in original file order, not the whole log.

To use your own data, choose **Open log**, drop one file, or **Paste text**. These replace the current dataset and clear its selection. To focus a time interval, click a nonempty chart bucket; use **Clear time filter** to undo. UTC timestamps, levels, services and literal case-insensitive search can be combined.

## Input and output

- UTF-8, one JSON object, array, or plain-text entry per line; accepts mixed files, blank lines, CRLF and UTF-8 BOM. Malformed JSON is treated as text. No automatic joining of stack traces.
- Structured aliases include `message/msg/body`, `level/severity/severityText`, `service/service.name/source/logger/name`, and `timestamp/time/ts/@timestamp`. Numeric Pino levels 10–60 are recognized. Plain text accepts an optional ISO timestamp and severity at the start of the line.
- Use timezone-qualified ISO timestamps. Epoch numbers covering common contemporary dates are recognized as seconds or milliseconds. Undated rows remain searchable but do not appear in chart buckets.
- The full file is held in browser memory: limit 5 MiB, 20,000 nonempty lines, 65,536 UTF-16 units per line. The view paginates at 50 rows; the service selector lists up to 200 names. Long integer identifiers should be quoted strings; unsafe numeric magnitudes are rejected. Like ordinary JavaScript, the parser uses floating-point numbers and retains only the last value for duplicate JSON keys.
- Export is **new, masked JSONL**, not an original byte-for-byte copy. Objects and arrays preserve their shape; raw lines become `{"message":"…"}`. Selected lines outside the current filter are included. Empty selections cannot export.

## Privacy and redaction

No log goes to the server. No local storage, cookies, external fonts, CDNs, telemetry, or outgoing API calls. The page content policy disables network connections. Clearing the workspace or closing the tab drops its records; downloaded exports remain on disk.

Before indexing or display, the parser masks known credential fields recursively (for example authorization headers, cookies, passwords, API keys, secret/token suffixes and email fields). For authorization, proxy-authorization, cookie and set-cookie, it also recognizes flattened header paths (such as `http.request.header.cookie`) and known credential fields represented as `{name, value}` pairs inside header containers. Common emails and bearer/basic credentials in string values are also masked; a recognized credential assignment in free text causes its entire remaining suffix to be removed. Nested objects beyond depth 32 are replaced by a marker.

**This is not a guarantee of anonymization.** Unrecognized credentials, private URLs, names, IPs, custom identifiers, multiline secrets and sensitive JSON *key names* can survive. One input can also be over-redacted. Inspect the selected rows and exported file before sharing. TraceLens is for interactive triage, not a compliance scanner, production log collector, or a terminal emulator.

## Why this scope?

[GitHub’s Actions documentation](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs) identifies searching and downloading logs as ordinary steps in troubleshooting failed jobs. The [2026 Stack Overflow developer survey](https://survey.stackoverflow.co/2026/ai/data) reports 41.9% in its broad workflow category for using AI to analyze data, logs, metrics or query results. That is context for an existing workflow, not evidence that these respondents need this specific product. TraceLens itself uses **no AI** and requires no production integration.

## Test

```sh
node --test
```

The dependency-free suite covers mixed parsing, timestamp windows, masking before search/export, selection order, precision limits and bounded input. All fixtures are fictional.

An optional Playwright check exercises the actual browser UI, downloads a masked file, checks mobile overflow, and watches for unexpected network requests. Start the server in another terminal. In a separate Python environment with `playwright` and Chromium installed:

```sh
python test/browser_smoke.py
# Or supply an existing Chromium binary:
python test/browser_smoke.py --chromium /path/to/chromium
```

## Source map

| Path | Purpose |
| --- | --- |
| `src/core.mjs` | Pure parsing, masking, filtering, bucketing and export |
| `src/app.mjs` | DOM, session state, file input and selection |
| `src/demo.mjs`, `examples/rollout.jsonl` | Synthetic demo and matching import fixture |
| `server.mjs` | Loopback-only static launcher |
| `test/` | Core tests and optional browser smoke test |

[MIT license](LICENSE).
