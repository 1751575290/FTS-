"""Deploy the test Compose stack and announce the ready revision once."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time
import feishu

ROOT = Path(__file__).resolve().parents[1]


def deploy(version, body):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", version):
        raise ValueError("请使用有效版本号")
    if not body.strip() or len(body) > 2000:
        raise ValueError("更新说明应为 1 至 2000 字")

    def compose(*args, **kwargs):
        return subprocess.run(
            ["docker", "compose", *args], cwd=ROOT, encoding="utf-8",
            env={**os.environ, "FTS_IMAGE_TAG": version}, check=True, **kwargs
        )

    config = json.loads(compose("config", "--format", "json", capture_output=True).stdout)
    if not any(str(p.get("published")) == "81" for p in config["services"]["web"].get("ports", [])):
        raise RuntimeError("当前 Compose 未配置测试服端口 81，已停止")
    compose("up", "--build", "-d", "--wait", "--wait-timeout", "180")
    for attempt in range(30):
        try:
            result = compose("exec", "-T", "web", "wget", "-qO-", "-T", "4",
                             "http://127.0.0.1/health", capture_output=True, timeout=10)
            if json.loads(result.stdout).get("status") == "UP":
                break
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, json.JSONDecodeError):
            pass
        time.sleep(2)
    else:
        raise RuntimeError("测试服未就绪，未发布站内信")

    for service, image in (("web", "fts-web"), ("api", "fts-backend")):
        current = compose("ps", "--status", "running", "--format", "{{.Image}}", service,
                          capture_output=True).stdout.strip()
        if current != f"{image}:{version}":
            raise RuntimeError("运行版本与发布版本不一致，未发布站内信")

    def sql(statement, *params):
        return compose("exec", "-T", "db", "psql", "-XAtq", "-U", "fts", "-d", "fts",
                       "-v", "ON_ERROR_STOP=1", "-v", "version=" + version, *params,
                       input=statement + ";\n", capture_output=True)

    def confirm(group):
        if group != "INTERNAL":
            raise ValueError("仅允许内部通知")
        sql("UPDATE fts_announcement SET internal_sent_at=now() WHERE version=:'version'")

    posted = sql("SELECT fts_pending_notifications(:'version', :'body', NULL)",
                 "-v", "body=" + body)
    pending = json.loads(posted.stdout)
    if not isinstance(pending, dict):
        raise RuntimeError("未能确认站内信发布结果")
    if "INTERNAL" in pending:
        feishu.test_update(version, {"INTERNAL": pending["INTERNAL"]}, confirm,
                           update_id=f"test/{version}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", help="默认使用当前 Git 提交号")
    parser.add_argument("--notes", type=Path, help="全站可见的 UTF-8 纯文本更新说明")
    args = parser.parse_args()
    revision = args.version or subprocess.check_output(
        ["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, text=True
    ).strip()
    notes = args.notes.read_text(encoding="utf-8-sig").strip() if args.notes else (
        "测试服新版本已上线。请保存正在编辑的内容后刷新页面，体验最新功能。"
    )
    deploy(revision, notes)
