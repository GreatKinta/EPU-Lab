"""Browser acceptance check against the isolated Docker Compose demo at 5184."""

import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:5184"
OUT = Path("output/security-demo")
OUT.mkdir(parents=True, exist_ok=True)


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def check(browser):
    errors = []

    def login(role, path):
        page = browser.new_page(viewport={"width": 1500, "height": 960})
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

    student = login("student", "/security-lab")
    expect(student).to_have_url(BASE + "/dashboard")
    expect(student.get_by_text("Security Lab", exact=True)).to_have_count(0)
    button(student, "Đăng xuất").click()
    expect(student.locator("input[type=password]").first).to_be_visible()
    print("Student redirected OK", flush=True)
    admin = login("admin", "/security-lab")
    try:
        expect(admin.locator(".sl-metrics")).to_be_visible()
        expect(admin.locator(".sl-metrics button").first).to_contain_text("5/5")
        expect(button(admin, "Xuất PDF")).to_be_enabled()
        admin.wait_for_timeout(450)
        admin.screenshot(path=OUT / "security-lab.png")
        admin.locator(".sl-nodes button").nth(1).click()
        admin.locator(".sl-explain button").click()
        expect(admin.locator(".sl-row")).to_have_count(6)
        expect(admin.locator(".sl-pill.skip")).to_have_count(1)
        admin.locator("summary").first.click()
        expect(admin.locator(".sl-row code").first).to_contain_text("default-src")
        button(admin, "Phiên & nhật ký").click()
        admin.locator(".sl-steps button").last.click()
        expect(admin.locator(".sl-note")).to_contain_text("401")
        expect(admin.locator(".sl-row").first).to_be_visible()
        admin.locator(".sl-row summary").last.click()
        expect(admin.locator(".sl-row[open] code")).to_have_count(2)
        button(admin, "OWASP Top 10").click()
        expect(admin.locator(".sl-row")).to_have_count(10)
        button(admin, "Kiểm thử").click()
        expect(admin.locator(".sl-suite")).to_have_count(3)
        button(admin, "Tổng quan").click()
        button(admin, "Demo phòng thủ").click()
        nav = admin.locator(".df-grid nav button")
        expect(nav).to_have_count(8)
        expect(admin.locator(".df-console")).to_contain_text(":term")
        nav.nth(1).click()
        expect(admin.locator(".df-text")).to_have_text("<b>Cảm biến</b> & đèn LED")
        nav.nth(2).click()
        admin.locator(".df-choices input").first.uncheck()
        expect(admin.locator(".df-main")).to_contain_text("403")
        nav.nth(3).click()
        button(admin, "Minh họa vượt hạn mức").click()
        expect(admin.locator(".df-main")).to_contain_text("3 lượt bị giới hạn")
        expect(admin.locator(".df-chart>div")).to_have_count(12)
        admin.locator(".df").screenshot(path=OUT / "defense.png")
        button(admin, "Đặt lại ví dụ").click()
        expect(admin.locator(".df-main")).to_contain_text("0 lượt bị giới hạn")
        nav.nth(4).click()
        for _ in range(5):
            button(admin, "Thêm một lần sai").click()
        expect(admin.locator(".df-main")).to_contain_text("423")
        nav.nth(5).click()
        button(admin, "Giảng viên").click()
        expect(admin.locator(".df-main .sl-suite").nth(1)).to_contain_text("Cho phép")
        nav.nth(6).click()
        button(admin, "Làm mới B").click()
        button(admin, "Thu hồi B").click()
        expect(admin.locator(".df-main")).to_contain_text("401")
        nav.nth(7).click()
        expect(admin.locator(".df-stats>div")).to_have_count(4)
        print("All defense scenarios OK", flush=True)
        for w in [390, 1024, 1440]:
            admin.set_viewport_size({"width": w, "height": 850})
            admin.wait_for_timeout(400)
            for item in admin.locator(".sl-tabs button").all():
                item.click()
                assert admin.evaluate("document.body.scrollWidth") <= w, (w, item.inner_text())
            button(admin, "Tổng quan").click()
            if w == 390:
                button(admin, "Demo phòng thủ").click()
                for mode in nav.all():
                    mode.click()
                    assert admin.evaluate("document.body.scrollWidth") <= w, mode.inner_text()
                button(admin, "Tổng quan").click()
                admin.evaluate("window.scrollTo(0,0)")
                admin.screenshot(path=OUT / "security-lab-mobile.png", full_page=True)
        admin.evaluate("window.print = () => window.printRequested = true")
        button(admin, "Xuất PDF").click()
        assert admin.evaluate("window.printRequested")
        pdfdir = Path("output/pdf")
        pdfdir.mkdir(exist_ok=True, parents=True)
        admin.pdf(
            path=pdfdir / "EPU-Lab-Security.pdf",
            format="A4",
            prefer_css_page_size=True,
            print_background=True,
        )
        print("Admin all tabs, layouts and PDF OK", flush=True)
        admin.route(
            "**/api/v1/security/overview",
            lambda route: route.fulfill(status=503, json={"message": "Thử nghiệm"}),
        )
        button(admin, "Kiểm tra lại").click()
        expect(admin.locator(".sl .ant-alert")).to_be_visible()
        expect(admin.locator(".sl-metrics")).to_have_count(0)
        expect(button(admin, "Xuất PDF")).to_be_disabled()
        admin.unroute("**/api/v1/security/overview")
        button(admin, "Kiểm tra lại").click()
        expect(admin.locator(".sl-metrics")).to_be_visible()
        expect(button(admin, "Xuất PDF")).to_be_enabled()
        print("Failure, retry OK", flush=True)
        assert not errors, errors
    finally:
        button(admin, "Đăng xuất").click()
        expect(admin.locator("input[type=password]").first).to_be_visible()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        expect.set_options(timeout=8000)
        try:
            check(browser)
        finally:
            browser.close()
