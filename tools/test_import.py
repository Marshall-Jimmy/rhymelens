from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.goto("http://127.0.0.1:4173/?static=1&song=02", wait_until="networkidle", timeout=60000)
    pg.wait_for_timeout(1500)
    pg.click("text=导入")
    pg.wait_for_timeout(600)
    pg.fill(".modal__input", "24381616")
    pg.click(".modal__go")
    pg.wait_for_timeout(4000)
    pg.screenshot(path=r"C:\Users\cronu\Documents\Workspace\rhymelens\im1.png")
    tracks = pg.locator(".track").count()
    print("tracks:", tracks)
    if tracks:
        pg.locator(".track__add").first.click()
        pg.wait_for_timeout(3500)
        pg.screenshot(path=r"C:\Users\cronu\Documents\Workspace\rhymelens\im2.png")
        print("imported button:", pg.locator(".track__add").first.inner_text())
    b.close()
