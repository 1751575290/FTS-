"""FTS release messages using a group webhook or an authorized app bot."""
import base64
import hmac
import http.client
import json
import os
import re
import sys
import time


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


def send_app(prefix, text):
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
    if not app_id or not secret or not name or not re.fullmatch(r"oc_[a-zA-Z0-9_-]+", chat_id):
        raise RuntimeError(f"缺少飞书应用配置或 {prefix}CHAT_ID / CHAT_NAME")
    auth = request("/open-apis/auth/v3/tenant_access_token/internal",
                   {"app_id": app_id, "app_secret": secret})
    token = auth.get("tenant_access_token")
    if not token:
        raise RuntimeError("未获取到飞书应用令牌")
    info = request("/open-apis/im/v1/chats/" + chat_id, None, token)
    if (info.get("data") or {}).get("name") != name:
        raise RuntimeError("群名称和会话 ID 不匹配，停止发送")
    request("/open-apis/im/v1/messages?receive_id_type=chat_id",
            {"receive_id": chat_id, "msg_type": "text",
             "content": json.dumps({"text": text}, ensure_ascii=False)}, token)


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


def main_update(source, link):
    send("INTERNAL", f"【游族财税】{source} 主干已更新\n查看本次提交\n{link}")


def test_update(version, pending, confirm):
    failed = []
    for group in ("INTERNAL", "EXTERNAL"):
        if group not in pending:
            continue
        suffix = f" · {version}" if group == "INTERNAL" else ""
        try:
            send(group, f"【游族财税】测试服已更新{suffix}\n{pending[group]}")
        except RuntimeError:
            failed.append(group)
        else:
            confirm(group)
    if failed:
        raise RuntimeError("测试服已就绪，飞书未确认送达 " + ", ".join(failed))


if __name__ == "__main__":
    env = os.environ
    if env.get("GITHUB_ACTIONS") == "true":
        main_update("GitHub", f"{env['GITHUB_SERVER_URL']}/{env['GITHUB_REPOSITORY']}/commit/{env['GITHUB_SHA']}")
    elif env.get("GITLAB_CI") == "true":
        main_update("GitLab", f"{env['CI_PROJECT_URL']}/-/commit/{env['CI_COMMIT_SHA']}")
    else:
        sys.exit("主干消息仅由 CI 触发")
