"""打开抖音视频页，拦截真实播放地址。"""
import sys
import json
from playwright.sync_api import sync_playwright

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")


def grab(video_id: str):
    urls = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=False, args=["--mute-audio"])
        ctx = browser.new_context(user_agent=UA, viewport={"width": 1280, "height": 860})
        page = ctx.new_page()

        def on_resp(resp):
            u = resp.url
            if "douyinvod" in u or ".mp4" in u or "mime_type=video" in u:
                urls.append(u)

        page.on("response", on_resp)
        page.goto(f"https://www.douyin.com/video/{video_id}", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(9000)
        try:
            page.evaluate("() => { const v = document.querySelector('video'); if (v) v.play(); }")
        except Exception:
            pass
        page.wait_for_timeout(4000)
        title = page.title()
        browser.close()

    print("TITLE:", title)
    uniq = []
    for u in urls:
        if u not in uniq:
            uniq.append(u)
    for u in uniq[:6]:
        print("URL:", u[:220])
    return uniq


if __name__ == "__main__":
    grab(sys.argv[1])
