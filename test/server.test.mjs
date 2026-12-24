import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createLocalServer } from "../server.mjs";

test("loopback serves the UI graph; POST and non-UI files are not served", async () => {
  const server = createLocalServer();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    const home = await fetch(base);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /class="inspector"/);
    for (const [path, type] of [
      ["/src/app.mjs", "javascript"],
      ["/src/core.mjs", "javascript"],
      ["/src/demo.mjs", "javascript"],
      ["/styles.css", "css"],
      ["/mark.svg", "svg"],
    ]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.ok(response.headers.get("content-type").includes(type));
      assert.ok((await response.text()).length > 100);
    }
    const head = await fetch(base + "/styles.css", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    assert.equal(
      (await fetch(base, { method: "POST", body: "synthetic only" })).status,
      404,
    );
    assert.equal((await fetch(base + "/README.md")).status, 404);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
