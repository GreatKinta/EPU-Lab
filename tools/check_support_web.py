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

    title = "Cảm biến nhiệt độ · " + uuid.uuid4().hex[:5]
    student = login("student", "/contact?category=EQUIPMENT_ISSUE&equipment_code=ESP32-01")
    expect(student.locator("#equipment_code")).to_have_value("ESP32-01")
    student.locator("#subject").fill(title)
    student.locator("#message").fill(
        "Cảm biến nhiệt độ hiển thị 0 °C. Nhờ phòng Lab kiểm tra giúp em."
    )
    student.locator(".ant-modal button[type=submit]").click()
    expect(student.locator(".tc-message")).to_have_count(1)
    assert "ticket=" in student.url
    staff = login("staff", "/contact")
    staff.locator(".tc-ticket").filter(has_text=title).click()
    button(staff, "Tiếp nhận").click()
    expect(student.locator(".tc-tags")).to_contain_text("Đang xử lý")

    def send(page, body):
        page.get_by_label("Tin nhắn hỗ trợ", exact=True).fill(body)
        page.get_by_label("Tin nhắn hỗ trợ", exact=True).press("Enter")

    send(staff, "Em kiểm tra lại chân DATA của DHT22 và GPIO trên mạch nhé.")
    expect(student.locator(".tc-message")).to_have_count(2)
    send(student, "Em đã chỉnh GPIO, cảm biến có tín hiệu rồi ạ.")
    expect(staff.locator(".tc-message")).to_have_count(3)
    student.screenshot(path=OUT / "inbox.png", full_page=True)
    button(staff, "Đóng phiếu").click()
    expect(student.locator(".tc-compose")).to_have_count(0)
    expect(student.locator(".tc-tags")).to_contain_text("Đã xử lý")
    button(staff, "Mở lại phiếu").click()
    expect(student.locator(".tc-compose")).to_be_visible()
    student.reload()
    expect(student.locator(".tc-message")).to_have_count(3)
    student.set_viewport_size({"width": 390, "height": 880})
    student.wait_for_timeout(650)
    student.screenshot(path=OUT / "inbox-mobile.png", full_page=True)
    assert student.evaluate("document.body.scrollWidth") <= 390
    button(student, "Về danh sách").click()
    expect(student.locator(".tc-list")).to_be_visible()
    student.locator(".tc-ticket").filter(has_text=title).click()
    expect(student.locator(".tc-message")).to_have_count(3)
    student.get_by_role("link", name="Tin nhắn riêng · E2EE").click()
    expect(student).to_have_url(BASE + "/messages")
    expect(student.get_by_text("Nhắn tin bảo mật đầu-cuối", exact=True)).to_be_visible()
    expect(student.locator(".tc-message")).to_have_count(0)
    print("Thread, two roles, closing, reopening, reload, mobile, separate E2EE OK", flush=True)
    for page in [student, staff]:
        button(page, "Đăng xuất").click()
        expect(page.locator("input[type=password]").first).to_be_visible()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        expect.set_options(timeout=8000)
        try:
            check(browser)
        finally:
            browser.close()
