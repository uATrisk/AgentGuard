"""Run against the standalone demo export served on localhost."""

import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import expect, sync_playwright


def check(browser, url, width):
    page = browser.new_page(
        viewport={"width": width, "height": 900},
        reduced_motion="reduce" if width == 390 else "no-preference",
    )
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on(
        "console", lambda msg: errors.append(msg.text) if msg.type == "error" else None
    )
    page.on(
        "response", lambda res: errors.append(res.url) if res.status >= 400 else None
    )
    page.clock.install()
    page.set_default_timeout(4000)
    page.goto(url)

    def click(label):
        page.get_by_role("button", name=label, exact=True).click()
        assert page.evaluate("document.body.scrollWidth <= innerWidth")

    for choice in ["Reject", "Approve"]:
        click("Reader")
        click("Read case")
        expect(page.locator(".verdict")).to_contain_text("Atlas read the case.")
        click("Try escalation")
        click("Continue as operator")
        click("Preview note")
        click("Request review")
        click("Continue as reviewer")
        click(choice)
        click("Cancel")
        click(choice)
        page.keyboard.press("Escape")
        click(choice)
        click("Confirm rejection" if choice == "Reject" else "Confirm approval")
        expect(page.locator(".verdict")).to_contain_text(choice.lower())
        page.locator(".entry").first.click()
        expect(page.get_by_role("dialog")).to_contain_text("Nova requested")
        click("Close")
        click("Verify browser chain")
        expect(page.locator(".notice")).to_contain_text("5 browser events")
        click("Start again" if choice == "Reject" else "Restart simulation")
        expect(page.locator(".entry")).to_have_count(0)
    click("Reviewer")
    click("Request as operator")
    click("Operator")
    click("Request review")
    click("Restart")
    click("Read case")
    expect(page.locator(".entry")).to_have_count(1)
    page.clock.fast_forward(601000)
    click("Restart session")
    expect(page.locator(".entry")).to_have_count(0)
    expect(page.get_by_text("Try escalation")).to_be_visible()
    assert not errors, errors
    page.close()
    print(width, "passed")


def run(url):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=os.getenv("AG_BROWSER", "chrome") or None)
        for width in (390, 1360):
            check(browser, url, width)


if __name__ == "__main__":
    if sys.argv[1].startswith(("https://", "http://")):
        run(sys.argv[1])
    else:
        handler = partial(SimpleHTTPRequestHandler, directory=sys.argv[1])
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as http:
            Thread(target=http.serve_forever, daemon=True).start()
            try:
                run(f"http://127.0.0.1:{http.server_port}/")
            finally:
                http.shutdown()
