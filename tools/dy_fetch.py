"""抖音「韵脚检查」视频下载：拦截 DASH 流 -> 分别下音视频 -> ffmpeg 合并。"""
import os
import subprocess
import sys
from playwright.sync_api import sync_playwright

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
if not os.path.exists(FF):
    FF = "ffmpeg"


def fetch(video_id: str, out_path: str) -> bool:
    vurl = aurl = None
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=False, args=["--mute-audio"])
        ctx = browser.new_context(user_agent=UA, viewport={"width": 1280, "height": 860})
        page = ctx.new_page()
        seen = []

        def on_resp(resp):
            nonlocal vurl, aurl
            u = resp.url
            if "douyinvod" not in u:
                return
            seen.append(u)
            if "media-video" in u and vurl is None:
                vurl = u
            elif "media-audio" in u and aurl is None:
                aurl = u

        page.on("response", on_resp)
        page.goto(f"https://www.douyin.com/video/{video_id}", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(9000)
        try:
            page.evaluate("() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play(); } }")
        except Exception:
            pass
        page.wait_for_timeout(4000)

        if not vurl:
            print("NO_VIDEO_URL", len(seen))
            browser.close()
            return False

        print("video:", vurl[:120])
        hdr = {"Referer": "https://www.douyin.com/", "User-Agent": UA, "Accept": "*/*"}
        r = page.request.get(vurl, headers=hdr)
        open(out_path + ".v.mp4", "wb").write(r.body())
        print("video bytes", os.path.getsize(out_path + ".v.mp4"))
        if aurl:
            r2 = page.request.get(aurl, headers=hdr)
            open(out_path + ".a.mp4", "wb").write(r2.body())
            print("audio bytes", os.path.getsize(out_path + ".a.mp4"))
        browser.close()

    if os.path.exists(out_path + ".a.mp4"):
        subprocess.run([FF, "-y", "-i", out_path + ".v.mp4", "-i", out_path + ".a.mp4",
                        "-c", "copy", "-movflags", "+faststart", out_path],
                       capture_output=True)
        os.remove(out_path + ".v.mp4")
        os.remove(out_path + ".a.mp4")
    else:
        os.replace(out_path + ".v.mp4", out_path)
    print("saved", out_path, os.path.getsize(out_path))
    return True


if __name__ == "__main__":
    fetch(sys.argv[1], sys.argv[2])
