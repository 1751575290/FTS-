"""Listen for FTS test stack starts. No periodic scans of the host or the repositories."""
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

STATE = Path("/var/lib/fts-test-notice/last")
SERVICES = ("web", "api", "worker")
DOCKER = "/usr/bin/docker"


def revision(images):
    if len(images) != 3:
        return None
    tag = images[0].partition(":")[2]
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", tag):
        return None
    expected = ["fts-test-web:" + tag] + ["fts-test-backend:" + tag] * 2
    return tag if images == expected else None


def ready():
    names = ["fts-test-" + service + "-1" for service in SERVICES]
    fmt = '{{if .State.Running}}{{.Config.Image}}{{end}}'
    result = subprocess.run([DOCKER, "inspect", "--format", fmt, *names],
                            timeout=8, capture_output=True, text=True, check=True)
    tag = revision(result.stdout.splitlines())
    if not tag:
        return None
    port = subprocess.check_output([DOCKER, "port", names[0], "80/tcp"], timeout=8, text=True).strip()
    if port != os.environ["FTS_TEST_ADDRESS"] + ":81":
        return None
    conn = http.client.HTTPConnection(port, timeout=5)
    try:
        conn.request("GET", "/health")
        resp = conn.getresponse()
        if resp.status == 200 and json.loads(resp.read(4096)).get("status") == "UP":
            return tag
    finally:
        conn.close()


def check(path, probe, send, baseline=False):
    tag = probe()
    if not tag:
        return False
    if path.exists() and path.read_text() == tag:
        return True
    if not baseline:
        send(tag)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(tag)
    tmp.replace(path)
    print("Recorded release", tag, flush=True)
    return True


def highlights():
    """Read public release notes from the deployed web bundle, never from a branch tip."""
    try:
        result = subprocess.run(
            [DOCKER, "exec", "fts-test-web-1", "head", "-c", "16384",
             "/usr/share/nginx/html/fts-updates.json"],
            capture_output=True, encoding="utf-8", timeout=6,
        )
        if result.returncode == 0:
            rows = json.loads(result.stdout)
            if isinstance(rows, list) and all(isinstance(row, str) for row in rows):
                return rows
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return []


def description(tag, rows, previous):
    if tag in previous:
        return f"• 测试服已切回此前部署的版本 {tag}。"
    old = {line for version in previous.values() for line in version}
    return feishu.brief(row for row in rows if row not in old) or "本次未提供新的功能说明。"


def send_internal(message, update_id=None):
    config = json.loads((Path(os.environ["CREDENTIALS_DIRECTORY"]) / "agent").read_text())
    os.environ["FTS_FEISHU_TARGET"] = json.dumps(config["target"])
    os.environ["FTS_FEISHU_APP_SECRET"] = config["secret"]
    try:
        if update_id:
            feishu.send_app("FTS_FEISHU_INTERNAL_", message, update_id)
        else:
            feishu.send("INTERNAL", message)
    finally:
        del os.environ["FTS_FEISHU_APP_SECRET"]


def notify(tag, initial=False):
    history = STATE.with_name("highlights.json")
    previous = json.loads(history.read_text(encoding="utf-8")) if history.exists() else {}
    rows = highlights()
    if ready() != tag:
        raise RuntimeError("读取说明期间测试服版本发生变化")
    if not initial:
        intro = description(tag, rows, previous)
        message = (f"【{feishu.BRAND}】测试服已更新 · {tag}\n{intro}\n请保存工作后刷新页面。"
                   f"\nhttp://{os.environ['FTS_TEST_ADDRESS']}:81/revenue")
        # Keep independent receipts while the other recipient is being retried.
        check(STATE.with_name("primary"), lambda: tag, lambda _: send_internal(message))
        if (os.getenv("FTS_FEISHU_UPDATES_TARGET") and tag not in previous and STATE.exists()
                and STATE.read_text() != tag):
            check(STATE.with_name("updates"), lambda: tag, lambda _: send_internal(message, "test/" + tag))
    previous.setdefault(tag, rows)
    tmp = history.with_suffix(".tmp")
    tmp.write_text(json.dumps(previous, ensure_ascii=False), encoding="utf-8")
    tmp.replace(history)


def baseline():
    tag = ready()
    if not tag:
        return False
    notify(tag, initial=True)
    return check(STATE, lambda: tag, notify, baseline=True)


def sync_release():
    tag = ready()
    if not tag:
        return False
    primary = STATE.with_name("primary")
    # A rollback can match the last fully delivered release while the primary
    # chat has already received a newer one. Reconcile its receipt as well.
    if STATE.exists() and STATE.read_text() == tag and primary.exists() and primary.read_text() != tag:
        notify(tag)
        return True
    return check(STATE, lambda: tag, notify)


def reconcile():
    for delay in (0, 3, 6, 10, 20, 30, 60, 90):
        time.sleep(delay)
        try:
            if sync_release():
                return
        except (OSError, RuntimeError, ValueError, subprocess.SubprocessError, http.client.HTTPException) as exc:
            print("Release check:", type(exc).__name__, flush=True)
    print("Release not confirmed; waiting for next start", flush=True)


def listen():
    args = [DOCKER, "events", "--since", str(int(time.time())), "--filter", "type=container",
            "--filter", "event=start", "--filter", "label=com.docker.compose.project=fts-test",
            "--format", '{{index .Actor.Attributes "com.docker.compose.service"}}']
    with subprocess.Popen(args, stdout=subprocess.PIPE, text=True) as stream:
        reconcile()
        for line in stream.stdout:
            if line.strip() in SERVICES:
                reconcile()
    raise RuntimeError("Docker event stream closed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--baseline"]:
        sys.exit(0 if baseline() else 1)
    listen()
