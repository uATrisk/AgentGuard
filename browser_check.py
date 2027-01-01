"""Use a separate schema and private test identities against a real uvicorn server."""

import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

import httpx
import psycopg
from playwright.sync_api import expect, sync_playwright
from psycopg.conninfo import make_conninfo

import runtime


def check(page, base, docs_dir=None):
    page.set_default_timeout(5000)
    if docs_dir:
        page.emulate_media(reduced_motion="reduce")
    failures = []
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.on(
        "response",
        lambda response: (
            failures.append(response.url) if response.status == 404 else None
        ),
    )
    page.goto(base)
    page.evaluate("document.fonts.ready")

    def login(name):
        page.get_by_label("Access key").fill(runtime.keys()[name])
        page.get_by_role("button", name="Open console").click()
        expect(page.get_by_role("heading", name="Overview")).to_be_visible()

    def run_tool(tool, case_id=None):
        if case_id:
            page.locator(".case").filter(has_text=case_id).click()
        label = {
            "case.read": "Read case",
            "note.preview": "Redact note",
            "case.escalate": "Escalate case",
        }[tool]
        page.get_by_role("button", name=label, exact=True).click()
        if tool == "note.preview":
            expect(page.locator(".synthetic-warning")).to_contain_text(
                "Synthetic data only"
            )
        page.get_by_role("button", name="Run tool").click()

    def assert_no_horizontal_overflow(label):
        overflow = page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if not overflow:
            print(
                page.evaluate(
                    """Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().right>innerWidth).map(e=>[e.className,e.getBoundingClientRect().right]).slice(0,12)"""
                )
            )
        assert overflow, f"Horizontal page overflow on {label}"

    for width in (390, 820, 1360):
        page.set_viewport_size({"width": width, "height": 860})
        assert_no_horizontal_overflow(f"landing-{width}")
        expect(page.locator(".brief .people h3")).to_have_count(3)
        expect(page.locator(".evidence")).to_contain_text("24 of 26")
        expect(page.get_by_role("link", name="Try the demo")).to_have_attribute(
            "href", "https://huggingface.co/spaces/anshtomarrr/AgentGuard"
        )
        if docs_dir:
            page.screenshot(
                path=str(Path(docs_dir) / f"landing-{width}.png"), full_page=True
            )
    page.get_by_role("button", name="Follow a request").click()
    for title in ("Agent", "Gateway", "Policy", "Reviewer", "Audit log"):
        expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
        page.get_by_role(
            "button", name="Finish" if title == "Audit log" else "Next"
        ).click()
    page.get_by_role("button", name="Sign in", exact=True).click()
    expect(page.locator(".roles dt")).to_have_count(3)
    expect(page.locator(".brand").first).to_have_css(
        "font-family", "Michroma, sans-serif"
    )
    expect(page.locator(".brand svg")).to_have_count(0)
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "login.png"), full_page=True)
    page.get_by_role("button", name="Access guide").click()
    expect(page.get_by_text("./key.sh nova")).to_be_visible()
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 390, "height": 850})
    assert_no_horizontal_overflow("signin-mobile")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "signin-mobile.png"))
    page.set_viewport_size({"width": 1360, "height": 860})
    # 1. Reader denied escalation + keyboard-accessible audit details
    login("atlas")
    page.evaluate("document.fonts.ready")
    for width in [820, 1024, 1360]:
        page.set_viewport_size({"width": width, "height": 860})
        assert_no_horizontal_overflow("index-" + str(width))
        assert page.evaluate("""document.querySelector('.togglefeed').getBoundingClientRect().top >=
            document.querySelector('.history h2').getBoundingClientRect().bottom"""), (
            "History filters overlap the heading"
        )
    if docs_dir and not page.locator(".reply").count():
        page.screenshot(path=str(Path(docs_dir) / "empty.png"), full_page=True)
    run_tool("case.escalate", "AG-104")
    expect(page.locator(".reply")).to_contain_text("role blocked")
    first_details = page.locator("button.row-btn").first
    first_details.focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("region", name="Audit event details")).to_be_visible()
    expect(page.locator(".detail-panel")).to_contain_text("Pre-insert handler time")
    page.get_by_role("button", name="Close event details").click()
    expect(page.get_by_role("region", name="Audit event details")).to_be_hidden()
    page.get_by_role("button", name="Sign out").click()
    expect(page.get_by_label("Access key")).to_be_visible()

    # 2. Operator redaction preview + warning + multiple pending requests
    login("nova")
    page.get_by_role("button", name="Toggle sidebar").click()
    page.get_by_role("button", name="Toggle sidebar").click()
    page.locator(".case").nth(1).click()
    expect(page.locator(".folio")).to_contain_text("AG-205")
    run_tool("note.preview", "AG-104")
    expect(page.locator(".reply")).to_contain_text("[EMAIL]")
    expect(page.locator(".reply")).to_contain_text("[CARD]")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "operator.png"), full_page=True)
    page.set_viewport_size({"width": 390, "height": 850})
    assert_no_horizontal_overflow("operator-mobile")
    page.get_by_role("button", name="Switch case").click()
    expect(page.get_by_role("dialog")).to_be_visible()
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "picker.png"))
    page.get_by_role("dialog").get_by_role("button", name="Delivery dispute").click()
    expect(page.get_by_role("dialog")).to_be_hidden()
    page.get_by_role("button", name="Case tools").click()
    expect(
        page.get_by_role("dialog").get_by_role("button", name="Run tool")
    ).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".folio")).to_contain_text("Delivery dispute")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "delivery.png"))
    page.set_viewport_size({"width": 1360, "height": 860})
    run_tool("case.escalate", "AG-104")
    expect(page.locator(".reply")).to_contain_text("human required")
    run_tool("case.escalate", "AG-205")
    expect(page.locator(".reply")).to_contain_text("human required")
    run_tool("case.escalate", "AG-307")
    expect(page.locator(".reply")).to_contain_text("human required")

    # Verify empty filter state & reset
    page.get_by_role("button", name="Audit trail").click()
    expect(page.get_by_role("heading", name="Audit trail")).to_be_visible()
    page.get_by_label("Filter events").fill("no-such-match-xyz")
    expect(page.get_by_text("No matching activity found")).to_be_visible()
    page.get_by_role("button", name="Clear filters").click()
    expect(page.locator(".row-btn").first).to_be_visible()

    # Operator checking pending reference shows companion pending status
    page.locator(".row-btn").first.click()
    expect(page.locator(".detail-panel")).to_contain_text("still pending human review")
    page.get_by_role("button", name="Close event details").click()
    page.get_by_role("button", name="Sign out").click()

    # 3. Reviewer: Cancel and Escape produce no POST and restore focus
    login("rhea")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "queue.png"), full_page=True)
    if docs_dir:
        page.locator(".history").screenshot(path=str(Path(docs_dir) / "activity.png"))
    page.locator(".case").nth(1).click()
    expect(page.locator(".folio")).to_contain_text("Duplicate charge")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "duplicate.png"), full_page=True)
    page.locator(".case").first.click()
    page.get_by_role("button", name="AG-104 only").click()
    expect(page.locator(".journal .row-btn")).to_have_count(3)
    page.get_by_role("button", name="All cases").click()
    # Each case keeps its own request even when grouped by minute.
    expect(page.locator(".journal .row-btn")).to_have_count(5)
    for case_name, code in (
        ("Delivery dispute", "AG-307"),
        ("Duplicate charge", "AG-205"),
        ("Payment review", "AG-104"),
    ):
        page.locator(".journal .row-btn").filter(has_text=case_name).first.click()
        expect(page.locator(".detail-panel")).to_contain_text(code)
        expect(page.locator(".detail-panel")).to_contain_text("human required")
        page.keyboard.press("Escape")
    page.get_by_role("button", name="View approvals").click()
    expect(page.get_by_role("heading", name="Approvals")).to_be_visible()

    expect(page.locator(".approvals time").first).to_contain_text("left")
    expect(page.locator(".approvals .row").first).to_contain_text(
        "requires a separate reviewer"
    )
    for width in [390, 820, 1360]:
        page.set_viewport_size({"width": width, "height": 860})
        assert_no_horizontal_overflow(f"approvals-{width}")
    posts = []
    page.on(
        "request",
        lambda req: posts.append(req.url) if req.method == "POST" else None,
    )

    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "approvals.png"), full_page=True)

    approve_btn = page.get_by_role("button", name="Approve", exact=True).first
    approve_btn.click()
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    expect(dialog).to_contain_text("AG-104")
    expect(dialog).to_contain_text("nova")
    page.get_by_role("button", name="Cancel").click()
    expect(dialog).to_be_hidden()
    assert posts == [], f"Cancel unexpectedly sent POST: {posts}"
    expect(approve_btn).to_be_focused()

    approve_btn.click()
    expect(dialog).to_be_visible()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    assert posts == [], f"Escape unexpectedly sent POST: {posts}"
    expect(approve_btn).to_be_focused()

    # 4. Stale/409 handling: resolve AG-307 out-of-band before confirming in UI
    rhea_headers = {"Authorization": "Bearer " + runtime.keys()["rhea"]}
    console_data = httpx.get(
        base + "/api/console", headers=rhea_headers, trust_env=False
    ).json()
    ag307 = next(p for p in console_data["pending"] if p["case_id"] == "AG-307")
    ag307_row = page.locator(".row", has_text="AG-307")
    ag307_row.get_by_role("button", name="Approve", exact=True).click()
    expect(dialog).to_be_visible()
    assert httpx.post(
        f"{base}/api/reviews/{ag307['id']}/reject",
        headers=rhea_headers,
        trust_env=False,
    ).is_success
    page.get_by_role("button", name="Confirm approval").click()
    expect(dialog).to_be_hidden()
    expect(page.locator(".alert-row")).to_contain_text("no longer pending")
    expect(page.locator(".row", has_text="AG-307")).to_have_count(0)
    page.get_by_role("button", name="Dismiss message").click()

    # 5. Reject AG-205 explicitly
    ag205_row = page.locator(".row", has_text="AG-205")
    ag205_row.get_by_role("button", name="Reject", exact=True).click()
    page.get_by_role("button", name="Confirm rejection").click()
    expect(page.locator(".reply")).to_contain_text("reviewer rejected")
    expect(page.locator(".row", has_text="AG-205")).to_have_count(0)

    # 6. Approve AG-104 with explicit confirmation
    ag104_row = page.locator(".row", has_text="AG-104")
    ag104_row.get_by_role("button", name="Approve", exact=True).click()
    expect(dialog).to_be_visible()
    page.get_by_role("button", name="Confirm approval").click()
    expect(page.locator(".reply")).to_contain_text("reviewer approved")

    # 7. Exact-reference correlation on Audit trail
    page.get_by_role("button", name="Audit trail").click()
    expect(page.locator(".chain")).to_contain_text("Not checked")
    page.get_by_role("button", name="Verify chain").click()
    expect(page.locator(".chain")).to_contain_text("Chain intact")
    for width in [390, 820, 1360]:
        page.set_viewport_size({"width": width, "height": 860})
        assert_no_horizontal_overflow(f"audit-{width}")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "audit.png"), full_page=True)
    approved_row = page.locator(".row-btn", has_text="approved").first
    approved_row.click()
    expect(page.locator(".detail-panel")).to_contain_text("Pre-insert handler time")
    page.get_by_role("button", name="Filter exact reference").click()
    expect(page.locator(".ref-bar")).to_contain_text("2 visible")
    expect(page.locator(".ref-bar")).to_contain_text(
        "Both request and resolution events are visible"
    )
    page.get_by_role("button", name="Clear reference").click()

    page.get_by_role("button", name="Blocked calls").click()
    expect(page.locator(".row-btn")).to_have_count(1)
    expect(page.locator(".row-btn")).to_contain_text("was denied")
    # 8. Overview escalated badge & optional screenshot
    page.get_by_role("button", name="Cases", exact=True).click()
    expect(page.locator(".casebox .escalated")).to_have_count(1)
    expect(page.locator(".inspector .escalated")).to_have_count(1)
    if os.getenv("AG_SCREENSHOT"):
        page.screenshot(path=os.environ["AG_SCREENSHOT"], full_page=True)
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "overview.png"), full_page=True)

    # 9. Mobile 390px overflow checks across tabs
    page.set_viewport_size({"width": 390, "height": 850})
    assert_no_horizontal_overflow("overview-mobile")
    assert page.locator("nav").evaluate(
        "n => n.getBoundingClientRect().top > innerHeight - 110"
    ), "Mobile dock must leave the account menu accessible"
    expect(page.locator("nav button")).to_have_count(4)
    expect(page.locator("nav svg")).to_have_count(0)
    expect(page.locator("nav [aria-current]")).to_have_text("Cases")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "mobile.png"), full_page=False)
    page.locator("nav").get_by_role("button", name="Approvals").click()
    assert_no_horizontal_overflow("approvals-mobile")
    page.get_by_role("button", name="Audit trail").click()
    page.locator(".row-btn").first.click()
    assert_no_horizontal_overflow("audit-mobile-details")
    page.get_by_role("button", name="Close event details").click()
    page.get_by_role("button", name="Policy").click()
    assert_no_horizontal_overflow("policy-mobile")
    expect(page.get_by_role("table")).to_contain_text("Review")
    for width in [820, 1360, 390]:
        page.set_viewport_size({"width": width, "height": 850})
        assert_no_horizontal_overflow(f"policy-{width}")
    if docs_dir:
        page.screenshot(path=str(Path(docs_dir) / "policy-mobile.png"), full_page=True)

    # 10. Clean sign-out
    page.get_by_role("button", name="Open menu").click()
    page.get_by_role("button", name="Sign out").click()
    expect(page.get_by_label("Access key")).to_be_visible()

    # 11. The operator can correlate decisions without seeing reader activity.
    page.set_viewport_size({"width": 1360, "height": 860})
    login("nova")
    page.get_by_role("button", name="Audit trail").click()
    expect(
        page.locator(".row-btn", has_text="rejected escalation").first
    ).to_be_visible()
    expect(page.locator(".row-btn", has_text="Atlas")).to_have_count(0)
    page.locator(".row-btn", has_text="approved escalation").first.click()
    page.get_by_role("button", name="Filter exact reference").click()
    expect(page.locator(".ref-bar")).to_contain_text("2 visible")
    page.get_by_role("button", name="Sign out").click()
    expect(page.get_by_label("Access key")).to_be_visible()

    for width in (390, 1360):
        page.set_viewport_size({"width": width, "height": 850})
        for actor in ("atlas", "nova", "rhea"):
            login(actor)
            if width == 390:
                page.get_by_role("button", name="Open menu").click()
            page.get_by_role("button", name="Refresh", exact=True).click()
            for tab in ("Approvals", "Audit trail", "Policy", "Cases"):
                page.locator("nav").get_by_role("button", name=tab, exact=True).click()
                expect(page.locator("nav [aria-current]")).to_have_text(tab)
                assert_no_horizontal_overflow(f"{actor}-{tab}-{width}")
                if tab == "Audit trail" and actor == "rhea":
                    page.get_by_role("button", name="Verify chain").click()
                    expect(page.locator(".chain")).to_contain_text("Chain intact")
                if tab == "Approvals" and actor == "rhea" and width == 390:
                    for case, action, confirmation in [
                        ("AG-205", "Reject", "rejection"),
                        ("AG-307", "Approve", "approval"),
                    ]:
                        row = page.locator(".row", has_text=case)
                        row.get_by_role("button", name=action, exact=True).click()
                        page.get_by_role(
                            "button", name="Confirm " + confirmation
                        ).click()
                        expect(row).to_have_count(0)

            if actor != "rhea":
                if width == 390:
                    page.get_by_role("button", name="Case tools").click()
                run_tool("case.read")
                expect(page.locator(".reply:visible")).to_contain_text("Allowed")
                page.keyboard.press("Escape")
                if width == 390:
                    for tool in ["note.preview", "case.escalate"]:
                        if actor == "nova":
                            page.get_by_role("button", name="Switch case").click()
                            page.locator("dialog .case").filter(
                                has_text="AG-205"
                            ).click()
                        page.get_by_role("button", name="Case tools").click()
                        run_tool(tool)
                        expect(page.locator(".reply")).to_contain_text(
                            "Denied"
                            if actor == "atlas"
                            else ("Requested" if tool == "case.escalate" else "Allowed")
                        )
                    if actor == "nova":
                        page.get_by_role("button", name="Switch case").click()
                        page.locator("dialog .case").filter(has_text="AG-307").click()
                        page.get_by_role("button", name="Case tools").click()
                        run_tool("case.escalate")
                        expect(page.locator(".reply")).to_contain_text("Requested")
            if width == 390:
                page.get_by_role("button", name="Open menu").click()
            page.get_by_role("button", name="Sign out").click()
            expect(page.get_by_label("Access key")).to_be_visible()
    assert not failures, failures

    print(
        "Browser flow passed: deny, details, warning, redact, cancel/escape, 409 conflict, reject, confirm approve, correlate, mobile"
    )


def main():
    docs_dir = os.getenv("AG_DOCS_DIR")
    with (
        tempfile.TemporaryDirectory() as temp,
        psycopg.connect(runtime.DSN, autocommit=True) as db,
    ):
        runtime.KEYFILE = Path(temp) / "keys.json"
        runtime.setup()
        schema = "ui_" + uuid.uuid4().hex
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        base = f"http://127.0.0.1:{port}"
        db.execute("CREATE SCHEMA " + schema)
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "gateway:app",
                "--port",
                str(port),
                "--no-access-log",
            ],
            env={
                **os.environ,
                "AG_DATA": temp,
                "AG_DATABASE_URL": make_conninfo(
                    runtime.DSN, options="-c search_path=" + schema
                ),
            },
        )
        try:
            for _ in range(80):
                try:
                    if httpx.get(base + "/api/health", trust_env=False).is_success:
                        break
                except httpx.ConnectError:
                    time.sleep(0.1)
            with sync_playwright() as p:
                browser = p.chromium.launch(channel=os.getenv("AG_BROWSER") or None)
                check(
                    browser.new_page(viewport={"width": 1360, "height": 860}),
                    base,
                    docs_dir=docs_dir,
                )
                browser.close()
        finally:
            process.terminate()
            process.wait(10)
            db.execute("DROP SCHEMA " + schema + " CASCADE")


if __name__ == "__main__":
    main()
