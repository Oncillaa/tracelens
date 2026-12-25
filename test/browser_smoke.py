"""Optional end-to-end checks for a locally running TraceLens. See README for setup."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:4173")
    parser.add_argument("--chromium", help="Path to a local Chromium executable")
    parser.add_argument("--screenshot", help="Optionally save the real 1440 × 1000 demo viewport")
    args = parser.parse_args()
    if urlsplit(args.url).hostname not in ("127.0.0.1", "localhost", "::1"):
        parser.error("Use a local TraceLens instance.")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium)
        page = browser.new_page(viewport={"width":1440,"height":1000}, device_scale_factor=1)
        errors, requests = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: requests.append(r.url))
        page.goto(args.url, wait_until="networkidle")
        expect(page.locator("#count")).to_have_text("20")
        expect(page.locator("#errors")).to_have_text("3")
        expect(page.locator("#masked")).to_have_text("2")
        if args.screenshot: page.screenshot(path=args.screenshot, animations="disabled")
        initial = len(requests)
        page.locator("#level").select_option("error")
        expect(page.locator(".row")).to_have_count(3)
        page.locator("#source").select_option("cache")
        expect(page.locator(".row")).to_have_count(1)
        page.locator("#select-page").check()
        expect(page.locator("#selection")).to_have_text("1 selected")
        expect(page.locator("#unzoom")).to_be_hidden()
        page.locator(".bucket:not([disabled])").first.click()
        expect(page.locator("#unzoom")).to_be_visible()
        page.locator("#unzoom").click()

        lines = ['{"level":"warn","message":"sample event","authorization":"FAKE_VALUE","email":"a@example.invalid","http.request.header.cookie":["session=FAKE_FLAT_COOKIE"],"headers":[{"name":"Cookie","value":"session=FAKE_PAIR_COOKIE"}]}',
                 'INFO no issue', '{"level":"error","message":"database delayed"}']
        page.locator("#paste").click()
        page.locator("#pasted").fill("\n".join(lines))
        page.locator("#inspect").click()
        expect(page.locator("#count")).to_have_text("3")
        page.get_by_role("button", name="Inspect line 1:", exact=False).click()
        expect(page.locator(".json")).to_contain_text("[redacted]")
        expect(page.locator(".json")).not_to_contain_text("FAKE_VALUE")
        expect(page.locator(".json")).not_to_contain_text("FAKE_FLAT_COOKIE")
        expect(page.locator(".json")).not_to_contain_text("FAKE_PAIR_COOKIE")
        page.get_by_role("checkbox", name="Select line 1", exact=True).check()
        page.locator("#search").fill("database")
        expect(page.locator(".row")).to_have_count(1)
        page.get_by_role("checkbox", name="Select line 3", exact=True).check()
        with page.expect_download() as downloaded: page.locator("#export").click()
        saved = Path(downloaded.value.path()).read_text()
        assert len(saved.splitlines()) == 2 and "FAKE_VALUE" not in saved and "example.invalid" not in saved
        assert "FAKE_FLAT_COOKIE" not in saved and "FAKE_PAIR_COOKIE" not in saved
        assert [x["level"] for x in map(json.loads, saved.splitlines())] == ["warn", "error"]
        page.locator("#file").set_input_files({"name":"pagination.log","mimeType":"text/plain","buffer":b"INFO sample log\n"*110})
        expect(page.locator("#count")).to_have_text("110")
        expect(page.locator(".row")).to_have_count(50)
        page.locator("#next").click(); page.locator("#next").click()
        expect(page.locator(".row")).to_have_count(10)
        page.locator("#file").set_input_files({"name":"invalid.log","mimeType":"text/plain","buffer":b"\xff\xff"})
        expect(page.locator("#notice")).to_contain_text("UTF-8")
        expect(page.locator("#count")).to_have_text("110")
        page.locator("#clear").click()
        expect(page.locator("#count")).to_have_text("0")
        expect(page.locator("#export")).to_be_disabled()
        page.set_viewport_size({"width":360,"height":800})
        page.locator("#demo").click()
        expect(page.locator("#count")).to_have_text("20")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "mobile overflow"
        page.locator(".rec").first.click()
        expect(page.locator("#line")).to_have_text("LINE 1")
        expect(page.locator(".rec[aria-current=true]")).to_have_count(1)
        page.locator("#back-to-stream").click()
        assert page.evaluate('document.activeElement.classList.contains("rec")')
        assert not errors, errors
        assert all(url.startswith("blob:") for url in requests[initial:]), requests[initial:]
        assert all(urlsplit(url).hostname in ("127.0.0.1","localhost","::1") for url in requests[:initial])
        print("PASS: real Chromium demo, filters, timeline, masking, export, file import, pagination, UTF-8 failure, clear, mobile layout, no outgoing requests.")
        browser.close()

if __name__ == "__main__":
    main()
