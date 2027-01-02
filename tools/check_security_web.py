"""Browser acceptance check against the isolated Docker Compose demo at 5184."""

import subprocess
import uuid
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:5184"
OUT = Path("output/security-demo")
OUT.mkdir(parents=True, exist_ok=True)


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def check(browser):
    errors = []

    def login(role, path, **options):
        page = browser.new_page(viewport={"width": 1500, "height": 960}, **options)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(13000)
        password = subprocess.check_output(
            [
                "docker",
                "compose",
                "-p",
                "epu_iot_test",
                "-f",
                "docker-compose.yml",
                "-f",
                "compose.iot-test.yml",
                "exec",
                "-T",
                "backend",
                "python",
                "-c",
                "from app.core.config import get_settings;print(get_settings().demo_password)",
            ],
            text=True,
        ).strip()
        page.goto(BASE + path)
        page.locator("input[id$=email]").first.fill(role + "@labchain.local")
        pwd = page.locator("input[type=password]").first
        pwd.fill(password)
        pwd.press("Enter")
        page.wait_for_selector(".sidebar")
        return page

    name = "Nông trại thông minh · " + uuid.uuid4().hex[:6]
    student = login("student", "/lab")
    student.locator(".coursegrid button").nth(17).click()
    student.locator(".kit canvas").wait_for()
    student.locator(".tools input").first.fill(name)
    expect(button(student, "Đã lưu")).to_be_visible(timeout=30000)
    student.goto(BASE + "/projects")
    card = student.locator("article").filter(has_text=name)
    button(card, "Chia sẻ & thu hồi").click()
    student.locator(".share-form input[type=email]").fill("staff@labchain.local")
    button(student.locator(".share-form"), "Chia sẻ").click()
    expect(student.locator(".share-recipient")).to_contain_text("Hết hạn")
    student.locator(".ant-modal").screenshot(path=OUT / "share.png")
    staff = login("staff", "/projects")
    shared = staff.locator("article").filter(has_text=name)
    expect(button(shared, "Mở bản sao")).to_be_visible()
    expect(button(shared, "Mở")).to_have_count(0)
    button(shared, "Mở bản sao").click()
    expect(staff.locator(".runbar h2")).to_contain_text("Bản sao")
    staff.goto(BASE + "/projects")
    expect(button(shared, "Mở bản sao")).to_be_visible()
    button(student.locator(".share-recipient"), "Thu hồi").click()
    expect(student.locator(".share-recipient")).to_have_count(0)
    with staff.expect_response(lambda r: "/lab/open_shared" in r.url) as response:
        button(shared, "Mở bản sao").click()
    assert response.value.status == 403
    expect(shared).to_have_count(0)
    print("Open copy, revoke, recheck stale recipient OK", flush=True)
    admin = login("admin", "/security")
    expect(admin.locator(".sec-chart")).to_be_visible()
    admin.get_by_role("button", name="Kiểm chứng chuỗi băm SHA-256").click()
    expect(admin.locator(".sec-proof")).to_be_visible()
    admin.locator(".sec-head").get_by_text("Phòng Lab", exact=True).click()
    denied = admin.locator(".sec-log tr").filter(has_text="Từ chối truy cập Lab").first
    expect(denied).to_be_visible()
    expect(admin.get_by_text("Không phát hiện sai lệch", exact=False)).to_be_visible()
    admin.wait_for_timeout(2400)
    admin.evaluate("window.scrollTo(0,0)")
    admin.screenshot(path=OUT / "overview.png")
    button(denied, "Tiếp nhận").click()
    button(denied, "Hoàn tất").click()
    expect(denied).to_contain_text("Đã xử lý")
    admin.locator(".sec-log").screenshot(path=OUT / "lab-log.png")
    admin.set_viewport_size({"width": 390, "height": 854})
    admin.wait_for_timeout(600)
    assert admin.evaluate("document.body.scrollWidth") <= 390
    admin.evaluate("window.scrollTo(0,0)")
    admin.screenshot(path=OUT / "mobile.png")
    # Identify just this run's other device, never a pre-existing session.
    device = "EPU-acceptance-" + uuid.uuid4().hex
    other = login("student", "/profile", user_agent=device)
    expect(other.get_by_text("Thiết bị hiện tại", exact=True)).to_be_visible()
    student.goto(BASE + "/profile")
    row = student.locator(".ant-list-item").filter(has=student.locator(f'[title="{device}"]'))
    expect(row).to_have_count(1)
    button(row, "Thu hồi").click()
    expect(row).to_have_count(0)
    other.reload()
    expect(other.locator("input[type=password]").first).to_be_visible()
    student.reload()
    expect(student.get_by_text("Thiết bị hiện tại", exact=True)).to_be_visible()
    print("Other device signed out, original still active OK", flush=True)
    assert not errors, errors
    print("Security Center and triage OK", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        expect.set_options(timeout=10000)
        try:
            check(browser)
        except Exception:
            for i, ctx in enumerate(browser.contexts):
                for page in ctx.pages:
                    page.screenshot(path=OUT / f"error{i}.png")
            raise
        finally:
            browser.close()
