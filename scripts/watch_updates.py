"""Internal-only poller for the FTS intranet. Run serially on a two-minute schedule."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import feishu

ROOT = Path(__file__).resolve().parent
REPO = "https://gitlab.uuzu.com/information/ytb_group/FTS"
SITE = "10.18.102.44:81"


def observe(state, value, send, stable=2):
    if not value or value == state.get("current"):
        state.pop("candidate", None)
        return
    if not state.get("current"):
        state["current"] = value
        return
    if stable > 1 and state.get("candidate") != value:
        state["candidate"] = value
        return
    send(value)
    state.update(current=value, sent=int(time.time()))
    state.pop("candidate", None)


def version(status, html, modified):
    if status != "UP" or "游族财税工作台" not in html:
        return None
    if not re.search(r'/assets/index-[\w-]+\.js', html):
        return None
    return hashlib.sha256(html.encode()).hexdigest()[:16]


def fetch(path):
    conn = http.client.HTTPConnection(SITE, timeout=8)
    try:
        conn.request("GET", path, headers={"Cache-Control": "no-cache"})
        resp = conn.getresponse()
        if resp.status != 200:
            raise RuntimeError("HTTP error")
        return resp.read(65536).decode(), resp.getheader("Last-Modified", "")
    finally:
        conn.close()


def test_site():
    status = json.loads(fetch("/health")[0]).get("status")
    return version(status, *fetch("/revenue"))


def master():
    env = {k:v for k,v in os.environ.items() if not k.startswith("FTS_")}
    env.update(GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="never")
    output = subprocess.run(["git", "ls-remote", "--exit-code", REPO + ".git", "refs/heads/master"],
                            capture_output=True, timeout=25, env=env, check=True, text=True).stdout
    match = re.fullmatch(r"([0-9a-f]{40})\s+refs/heads/master\s*", output)
    return match[1] if match else None


def main():
    path = ROOT / "watch-state.json"
    state = json.loads(path.read_text()) if path.exists() else {}
    checks = [
        ("gitlab", master, lambda sha: feishu.main_update("GitLab", REPO + "/-/commit/" + sha), 1),
        ("test", test_site, lambda rev: feishu.send("INTERNAL",
         f"【{feishu.BRAND}】测试服已更新 · 页面版本 {rev}\n健康检查通过，请保存工作后刷新页面。\nhttp://{SITE}/revenue"), 2),
    ]
    ok = True
    for key, probe, send, stable in checks:
        row = state.setdefault(key, {})
        try:
            value = probe()
            observe(row, value, send, stable)
            row["status"] = "ok" if value else "unavailable"
        except Exception as exc:
            row.pop("candidate", None)
            row["status"] = type(exc).__name__
        row["checked"] = int(time.time())
        ok &= row["status"] == "ok"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2))
        tmp.replace(path)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
