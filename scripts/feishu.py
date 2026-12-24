"""FTS release messages using a group webhook or an authorized app bot."""
import base64
from datetime import datetime
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid

BRAND = "游族财税FTS"

def send(group, text):
    prefix = f"FTS_FEISHU_{group}_"
    hook = os.getenv(prefix + "WEBHOOK", "")
    if not hook:
        return send_app(prefix, text)
    if not re.fullmatch(r"https://open\.feishu\.cn/open-apis/bot/v2/hook/[A-Za-z0-9_-]+", hook):
        raise RuntimeError(f"{prefix}WEBHOOK 未配置或格式无效")
    payload = {"msg_type": "text", "content": {"text": text}}
    secret = os.getenv(prefix + "SECRET")
    if secret:
        timestamp = str(int(time.time()))
        key = f"{timestamp}\n{secret}".encode()
        payload.update(timestamp=timestamp, sign=base64.b64encode(hmac.digest(key, b"", "sha256")).decode())
    request(hook.removeprefix("https://open.feishu.cn"), payload)


def send_app(prefix, text, update_id=None):
    app_id = os.getenv("FTS_FEISHU_APP_ID")
    secret = os.getenv("FTS_FEISHU_APP_SECRET")
    chat_id = os.getenv(prefix + "CHAT_ID", "")
    name = os.getenv(prefix + "CHAT_NAME")
    if prefix == "FTS_FEISHU_INTERNAL_" and os.getenv("FTS_FEISHU_TARGET"):
        try:
            target = json.loads(os.environ["FTS_FEISHU_TARGET"])
            app_id, chat_id, name = target["app_id"], target["chat_id"], target["name"]
        except (ValueError, KeyError, TypeError):
            raise RuntimeError("内群配置无效") from None
    if update_id:
        try:
            extra = json.loads(os.environ["FTS_FEISHU_UPDATES_TARGET"])
            if chat_id == extra["chat_id"]:
                return
            chat_id, name = extra["chat_id"], extra["name"]
        except (ValueError, KeyError, TypeError):
            raise RuntimeError("更新群配置无效") from None
    if not app_id or not secret or not name or not re.fullmatch(r"oc_[a-zA-Z0-9_-]+", chat_id):
        raise RuntimeError(f"缺少飞书应用配置或 {prefix}CHAT_ID / CHAT_NAME")
    auth = request("/open-apis/auth/v3/tenant_access_token/internal",
                   {"app_id": app_id, "app_secret": secret})
    token = auth.get("tenant_access_token")
    if not token:
        raise RuntimeError("未获取到飞书应用令牌")
    info = request("/open-apis/im/v1/chats/" + chat_id, None, token)
    chat = info.get("data") or {}
    if chat.get("name") != name:
        raise RuntimeError("群名称和会话 ID 不匹配，停止发送")
    body = {"receive_id": chat_id, "msg_type": "text",
            "content": json.dumps({"text": text}, ensure_ascii=False)}
    if update_id:
        if chat.get("external") is not False or chat.get("chat_status") != "normal":
            raise RuntimeError("无法确认更新群是正常内部群，停止发送")
        body["uuid"] = str(uuid.uuid5(uuid.NAMESPACE_URL, f"fts/{chat_id}/{update_id}"))
    request("/open-apis/im/v1/messages?receive_id_type=chat_id", body, token)


def request(path, payload, token=None):
    conn = http.client.HTTPSConnection("open.feishu.cn", timeout=10)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        body = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
        conn.request("POST" if body else "GET", path, body, headers)
        response = conn.getresponse()
        result = json.loads(response.read())
        if response.status != 200 or not isinstance(result, dict) or result.get("code", result.get("StatusCode")) != 0:
            raise RuntimeError("飞书接口返回错误，请检查机器人配置和权限")
        return result
    except (OSError, http.client.HTTPException, ValueError):
        raise RuntimeError("无法确认飞书请求结果") from None
    finally:
        conn.close()


def commit_notes(message):
    """Prefer explicit public-facing lines. Never forward the entire commit body."""
    lines = [line.strip() for line in message.splitlines() if line.strip()]
    marked = [m[1] for line in lines if (m := re.fullmatch(r"更新说明[：:]\s*(.+)", line))]
    if marked or not lines:
        return marked
    title = lines[0]
    if title.lower().startswith("merge "):
        return []
    return [re.sub(r"^(?:feat|fix|refactor|chore|test|ci|build|docs|perf|style)(?:\([^)]*\))?!?:\s+", "", title)]


def brief(lines):
    items = []
    for line in lines:
        text = " ".join(line.split()).lstrip("•- ")
        if not text or re.search(
            r"[<>@]|://|www\.|(?:password|secret|token|api[_-]?key|密码|口令|密钥)\s*[:=：]|[A-Za-z0-9_-]{32,}"
            r"|\d{7,}|\d[\d,]*(?:\.\d+)?\s*(?:元|万元|亿元|CNY|RMB)|[¥￥$]\s*\d"
            r"|^(?:see merge request|signed-off-by:|co-authored-by:|merge branch )", text, re.I
        ):
            continue
        text = text[:79] + "…" if len(text) > 80 else text
        if text not in items:
            items.append(text)
        if len(items) == 3:
            break
    return "\n".join("• " + item for item in items)


def main_update(source, link, notes=(), update_id=None):
    summary = brief(notes)
    intro = f"{summary}\n" if summary else ""
    message = f"【{BRAND}】{source} 主干已更新\n{intro}查看本次提交\n{link}"
    send("INTERNAL", message)


def gitlab_notes(env):
    message = env.get("CI_COMMIT_MESSAGE") or env.get("CI_COMMIT_TITLE", "")
    notes = commit_notes(message)
    if re.search(r"(?m)^\s*更新说明[：:]", message):
        return notes
    before, after = env.get("CI_COMMIT_BEFORE_SHA", ""), env["CI_COMMIT_SHA"]
    if all(re.fullmatch("[0-9a-f]{40}", sha) and sha != "0"*40 for sha in (before, after)):
        try:
            log = subprocess.check_output(
                ["git", "log", "--no-merges", "-20", "-z", "--format=%B", before + ".." + after, "--"],
                encoding="utf-8", errors="replace", timeout=8, stderr=subprocess.DEVNULL,
            )
            return [note for msg in log.split("\0") for note in commit_notes(msg)] or notes
        except (OSError, subprocess.SubprocessError):
            pass
    return notes


def changed(before, after):
    """Only a forward push with application changes qualifies for the extra chat."""
    if not all(re.fullmatch("[0-9a-f]{40}", sha) and sha != "0"*40 for sha in (before, after)):
        return False
    if before == after:
        return False
    try:
        ancestry = subprocess.run(["git", "merge-base", "--is-ancestor", before, after], timeout=15)
        if ancestry.returncode == 1:
            return False
        ancestry.check_returncode()
        paths = subprocess.check_output(["git", "diff", "--no-renames", "--name-only", "-z", before, after, "--"],
                                        timeout=15).decode("utf-8", errors="replace")
    except (OSError, subprocess.SubprocessError):
        print("无法核实本次代码变化，跳过更新群。", file=sys.stderr)
        return False
    for path in paths.split("\0"):
        if re.search(r"\.(test|spec)\.[^/]+$|/__tests__/", path):
            continue
        if path.startswith(("frontend/src/", "frontend/public/", "backend/src/main/java/",
                            "backend/src/main/resources/db/migration/")) or path == "frontend/index.html":
            return True
    return False


def recent_job(env):
    # A retried GitLab job still has source=push. Stay inside the message UUID window.
    try:
        created, started = (datetime.fromisoformat(env[key].replace("Z", "+00:00"))
                            for key in ("CI_PIPELINE_CREATED_AT", "CI_JOB_STARTED_AT"))
        return 0 <= (started - created).total_seconds() < 45 * 60
    except (KeyError, ValueError, TypeError):
        return False


def ci_update(env):
    update_id = None
    if env.get("GITHUB_ACTIONS") == "true":
        event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        if "[skip notice]" in (event.get("head_commit") or {}).get("message", "").split("\n")[0]:
            return
        if env.get("GITHUB_EVENT_NAME") == "push" and os.getenv("FTS_FEISHU_UPDATES_TARGET"):
            branch = event.get("repository", {}).get("default_branch")
            if (branch and env.get("GITHUB_REF") == "refs/heads/" + branch
                    and env.get("GITHUB_RUN_ATTEMPT") == "1" and event.get("after") == env["GITHUB_SHA"]
                    and not (event.get("forced") or event.get("created") or event.get("deleted"))
                    and changed(event.get("before", ""), env["GITHUB_SHA"])):
                update_id = "github/" + env["GITHUB_SHA"]
        commits = event.get("commits") or [event.get("head_commit") or {}]
        notes = [note for commit in reversed(commits) for note in commit_notes(commit.get("message", ""))]
        main_update("GitHub", f"{env['GITHUB_SERVER_URL']}/{env['GITHUB_REPOSITORY']}/commit/{env['GITHUB_SHA']}", notes, update_id)
    elif env.get("GITLAB_CI") == "true":
        if "[skip notice]" in env.get("CI_COMMIT_TITLE", ""):
            return
        if (env.get("CI_PIPELINE_SOURCE") == "push" and os.getenv("FTS_FEISHU_UPDATES_TARGET")
                and env.get("CI_DEFAULT_BRANCH") and env.get("CI_COMMIT_BRANCH") == env["CI_DEFAULT_BRANCH"]
                and env.get("CI_COMMIT_REF_PROTECTED") == "true" and recent_job(env)
                and changed(env.get("CI_COMMIT_BEFORE_SHA", ""), env["CI_COMMIT_SHA"])):
            update_id = "gitlab/" + env["CI_COMMIT_SHA"]
        notes = gitlab_notes(env)
        main_update("GitLab", f"{env['CI_PROJECT_URL']}/-/commit/{env['CI_COMMIT_SHA']}", notes, update_id)
    else:
        sys.exit("主干消息仅由 CI 触发")


def test_update(version, pending, confirm, update_id=None):
    failed = []
    for group in ("INTERNAL", "EXTERNAL"):
        if group not in pending:
            continue
        suffix = f" · {version}" if group == "INTERNAL" else ""
        try:
            body = pending[group]
            if group == "INTERNAL":
                body = brief(body.splitlines()) or "请在工作台查看版本说明。"
            message = f"【{BRAND}】测试服已更新{suffix}\n{body}"
            if group == "INTERNAL" and update_id and os.getenv("FTS_FEISHU_UPDATES_TARGET"):
                try:
                    send_app("FTS_FEISHU_INTERNAL_", message, update_id)
                except RuntimeError:
                    failed.append("UPDATES")
            try:
                send(group, message)
            except RuntimeError:
                failed.append(group)
                continue
            confirm(group)
        except RuntimeError:
            failed.append(group)
    if failed:
        raise RuntimeError("测试服已就绪，飞书未确认送达 " + ", ".join(failed))


if __name__ == "__main__":
    ci_update(os.environ)
