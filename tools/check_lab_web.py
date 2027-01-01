"""Exercise 3D on the local demo Compose project only. Requires Edge and Playwright."""

import subprocess

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:5184"


def check_catalog(page):
    page.goto(BASE + "/models/catalog")
    items = page.locator(".catalog nav button")
    expect(items).to_have_count(47)
    stage = page.locator(".catalog-stage")
    for item in items.all():
        key = item.get_attribute("data-kind")
        item.click()
        expect(item).to_have_attribute("aria-pressed", "true")
        expect(stage.get_by_role("status")).to_be_hidden()
        expect(stage.locator("canvas")).to_be_visible()
        if key in ("button", "bread"):
            page.get_by_role("button", name="Xem bản Adafruit").click()
            expect(stage.get_by_role("status")).to_be_hidden()
            expect(stage.locator("canvas")).to_be_visible()
            expect(page.locator(".catalog a[download]")).to_have_attribute(
                "href", f"/models/adafruit/{key}.glb"
            )
    page.locator(".catalog input").fill("nhan")
    expect(items).to_have_count(1)
    expect(items).to_have_attribute("data-kind", "button")
    expect(items).to_have_attribute("aria-pressed", "true")
    page.set_viewport_size({"width": 360, "height": 780})
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    print("47 models and 2 variants OK", flush=True)


def login(page):
    page.goto(BASE + "/lab")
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
    page.locator("input[id$=email]").first.fill("student@labchain.local")
    pwd = page.locator("input[type=password]").first
    pwd.fill(password)
    pwd.press("Enter")
    lessons = page.locator(".coursegrid button")
    expect(lessons).to_have_count(18)
    page.on("dialog", lambda dialog: dialog.accept())
    return lessons


def check_lessons(page):
    lessons = login(page)
    for index in range(18):
        lessons.nth(index).click()
        expect(page.locator(".kit canvas")).to_be_visible()
        expect(page.locator(".kit-wait")).to_be_hidden()
        expect(page.locator(".kit")).not_to_contain_text("Chỉ hiện trên mạch")
        with page.expect_response(lambda r: "/lab/tick" in r.url) as tick:
            page.get_by_role("button", name="▶ Chạy Python", exact=True).click()
        assert tick.value.status == 200, index + 1
        tick.value.finished()
        expect(page.locator(".work [role=alert]")).to_have_count(0)
        page.get_by_role("button", name="■ Dừng", exact=True).click()
        page.get_by_role("button", name="Mạch 2D", exact=True).click()
        expect(page.locator(".react-flow__node").nth(1)).to_be_attached()
        page.get_by_role("button", name="← Thư viện", exact=True).click()
        expect(lessons).to_have_count(18)
    print("18 lessons, Python and 2D OK", flush=True)


def check_editing(page):
    # Run at the fixed desktop viewport below to hit the spare DHT22 on the extra row.
    login(page).nth(17).click()

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    button("Mở rộng bàn thực hành").click()
    stage = page.locator(".kit-stage")
    expect(stage.locator("canvas")).to_be_visible()
    expect(page.locator(".kit-remove")).to_be_disabled()
    duplicate = page.locator(".kit-signals button[title=temp2]")
    original = page.locator(".kit-signals button[title=temp]")
    gpio = page.locator(".kit-control select")

    def add():
        page.locator(".bench .labrow .ant-select").first.click()
        page.keyboard.type("DHT22")
        page.locator(".ant-select-item-option").filter(has_text="DHT22").first.click()
        expect(duplicate).to_have_attribute("aria-pressed", "true")
        expect(stage).to_be_focused()

    add()
    page.keyboard.press("Control+z")
    expect(duplicate).to_have_count(0)
    add()
    button("▶ Chạy Python").click()
    expect(page.locator(".ant-message-error")).to_contain_text("temp2")
    button("Từ trên").click()
    expect(page.locator(".kit-wait")).to_be_hidden()
    # Allow the orthographic camera to redraw before the raycast.
    page.evaluate(
        "() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))"
    )
    box = stage.bounding_box()
    point = {"x": round(box["width"] * 0.75), "y": round(box["height"] * 0.26)}
    original.click()
    expect(gpio).to_have_value("27")
    stage.click(position=point, button="right")
    menu = page.locator(".kit-popup")
    expect(menu).to_contain_text("temp2")
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)
    stage.click(position=point, button="right")
    menu.get_by_role("button").click()
    expect(duplicate).to_have_count(0)
    expect(original).to_have_count(1)
    page.keyboard.press("Control+z")
    duplicate.click()
    gpio.select_option("18")
    page.locator(".kit-control input").fill("31")
    stage.click(position=point)
    expect(stage).to_be_focused()
    page.keyboard.press("Delete")
    expect(duplicate).to_have_count(0)
    page.keyboard.press("Delete")
    expect(page.locator(".kit-signals button")).to_have_count(6)
    page.keyboard.press("Control+z")
    duplicate.click()
    expect(gpio).to_have_value("18")
    expect(page.locator(".kit-control input")).to_have_value("31")
    title = page.locator(".tools input").first
    title.fill("QA · Editing the farm")
    title.press("Delete")
    expect(duplicate).to_have_count(1)
    button("Mạch 2D").click()
    node = page.locator('.react-flow__node[data-id="temp2"]')
    node.click()
    page.keyboard.press("Delete")
    expect(node).to_have_count(0)
    page.keyboard.press("Control+z")
    expect(node).to_have_count(1)
    button("Bàn 3D").click()
    duplicate.click()
    page.locator(".kit-remove").click()
    expect(duplicate).to_have_count(0)
    expect(title).to_have_value("QA · Editing the farm")
    original.click()
    expect(gpio).to_have_value("27")
    with page.expect_response(lambda r: "/lab/tick" in r.url) as tick:
        button("▶ Chạy Python").click()
    assert tick.value.status == 200
    original.click()
    page.keyboard.press("Delete")
    page.keyboard.press("Control+z")
    expect(original).to_have_count(1)
    expect(duplicate).to_have_count(0)
    expect(page.locator(".kit-remove")).to_be_disabled()
    page.locator(".work").evaluate("el=>el.scrollTop=550")
    expect(button("■ Dừng")).to_be_in_viewport()
    button("■ Dừng").click()
    button("Thu gọn").click()
    page.evaluate("window.scrollTo(0,550)")
    expect(button("▶ Chạy Python")).to_be_in_viewport()
    print(
        "3D context menu, duplicate IDs, GPIO, Delete, undo, run guard and scrolling OK",
        flush=True,
    )


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        expect.set_options(timeout=15000)
        for check in (check_editing, check_catalog, check_lessons):
            page = browser.new_page(viewport={"width": 1360, "height": 900})
            errors = []
            page.on("pageerror", lambda err, errors=errors: errors.append(str(err)))
            page.on(
                "response",
                lambda res, errors=errors: (
                    errors.append(res.url)
                    if res.status >= 400 and "/models/" in res.url
                    else None
                ),
            )
            check(page)
            page.close()
            assert not errors, errors
        browser.close()
