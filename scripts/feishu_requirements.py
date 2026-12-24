"""FTS Feishu work-order intake and Bitable sink.

The Feishu event subscription uses the PM Agent long connection.  This module
keeps parsing and persistence independent from the SDK so the event handler is
fast, deterministic, and easy to test.  It never stores credentials or source
messages in the repository.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any, Callable
import urllib.error
import urllib.parse
import urllib.request
import uuid


API_BASE = "https://open.feishu.cn/open-apis"
TABLE_NAME = "需求汇总"
DEFAULT_STATUS = "待评审"
DEFAULT_KIND = "需求"
DEFAULT_PRIORITY = "P1"

FIELD_SPECS = (
    {"field_name": "功能点", "type": 1},
    {"field_name": "类型", "type": 3, "property": {"options": [{"name": "需求"}, {"name": "BUG"}, {"name": "优化"}]}},
    {"field_name": "一级模块", "type": 1},
    {"field_name": "二级模块", "type": 1},
    {"field_name": "需求描述", "type": 1},
    {"field_name": "原型/截图", "type": 15},
    {"field_name": "优先级", "type": 3, "property": {"options": [{"name": "P0"}, {"name": "P1"}, {"name": "P2"}, {"name": "P3"}]}},
    {"field_name": "需求状态", "type": 3, "property": {"options": [{"name": "待评审"}, {"name": "待排期"}, {"name": "处理中"}, {"name": "待验收"}, {"name": "已确认"}, {"name": "已关闭"}]}},
    {"field_name": "是否处理", "type": 3, "property": {"options": [{"name": "未处理"}, {"name": "处理中"}, {"name": "已处理"}]}},
    {"field_name": "定位原因", "type": 1},
    {"field_name": "处理方案/结果", "type": 1},
    {"field_name": "提需人", "type": 1},
    {"field_name": "处理人", "type": 1},
    {"field_name": "提交时间", "type": 5},
    {"field_name": "工单来源", "type": 15},
    {"field_name": "工单ID", "type": 1},
)


@dataclass(frozen=True)
class Requirement:
    source_id: str
    title: str
    kind: str = DEFAULT_KIND
    parent_module: str = ""
    child_module: str = ""
    description: str = ""
    prototype: str = ""
    priority: str = DEFAULT_PRIORITY
    status: str = DEFAULT_STATUS
    handled: str = "未处理"
    requester: str = ""
    handler: str = ""
    reason: str = ""
    result: str = ""
    created_at: int = 0
    source_url: str = ""


def _message_text(content: Any) -> str:
    if isinstance(content, dict):
        value = content.get("text", "")
    else:
        value = content or ""
    if isinstance(value, str):
        try:
            decoded = json.loads(value)
            if isinstance(decoded, dict):
                value = decoded.get("text", value)
        except json.JSONDecodeError:
            pass
    return re.sub(r"<at[^>]*>.*?</at>", "", str(value), flags=re.I | re.S).strip()


KEYS = {
    "类型": "kind", "type": "kind",
    "一级模块": "parent_module", "所属父级模块": "parent_module",
    "二级模块": "child_module", "所属子级模块": "child_module",
    "功能点": "title", "标题": "title", "需求标题": "title",
    "需求描述": "description", "描述": "description", "问题描述": "description",
    "原型": "prototype", "原型截图": "prototype", "原型/截图": "prototype",
    "优先级": "priority", "需求状态": "status", "状态": "status",
    "是否处理": "handled", "定位原因": "reason", "处理方案/结果": "result",
    "处理方案": "result", "处理人": "handler", "提需人": "requester",
    "工单来源": "source_url", "工单链接": "source_url", "来源": "source_url",
}


def _parse_lines(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    free: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        match = re.match(r"^([^:：]{1,20})\s*[:：]\s*(.+)$", line)
        if match and match.group(1).strip() in KEYS:
            values[KEYS[match.group(1).strip()]] = match.group(2).strip()
        else:
            free.append(line)
    if "title" not in values and free:
        values["title"] = free[0]
        if len(free) > 1 and "description" not in values:
            values["description"] = "\n".join(free[1:])
    return values


def parse_event(event: dict[str, Any]) -> Requirement | None:
    if event.get("header", {}).get("event_type") not in (None, "im.message.receive_v1"):
        return None
    body = event.get("event") or {}
    sender = body.get("sender") or {}
    if sender.get("sender_type") == "bot":
        return None
    message = body.get("message") or {}
    if message.get("message_type") not in (None, "text"):
        return None
    text = _message_text(message.get("content"))
    if not text:
        return None
    values = _parse_lines(text)
    title = values.get("title", "").strip()
    description = values.get("description", "").strip()
    if not title or not description:
        raise ValueError("工单至少需要填写功能点和需求描述")
    sender_id = sender.get("sender_id") or {}
    requester = values.get("requester") or sender_id.get("open_id") or sender_id.get("user_id", "")
    source_id = message.get("message_id") or event.get("header", {}).get("event_id")
    if not source_id:
        raise ValueError("工单缺少可去重的消息 ID")
    created_at = int(message.get("create_time") or 0)
    if created_at < 10_000_000_000:
        created_at *= 1000
    return Requirement(
        source_id=str(source_id), title=title, description=description,
        kind=values.get("kind", DEFAULT_KIND), parent_module=values.get("parent_module", ""),
        child_module=values.get("child_module", ""), prototype=values.get("prototype", ""),
        priority=values.get("priority", DEFAULT_PRIORITY), status=values.get("status", DEFAULT_STATUS),
        handled=values.get("handled", "未处理"),
        requester=requester, handler=values.get("handler", ""), reason=values.get("reason", ""),
        result=values.get("result", ""), created_at=created_at,
        source_url=values.get("source_url", ""),
    )


def record_fields(item: Requirement) -> dict[str, Any]:
    fields = {
        "功能点": item.title, "类型": item.kind, "一级模块": item.parent_module,
        "二级模块": item.child_module, "需求描述": item.description,
        "优先级": item.priority, "需求状态": item.status, "是否处理": item.handled,
        "定位原因": item.reason, "处理方案/结果": item.result, "提需人": item.requester,
        "处理人": item.handler, "工单ID": item.source_id,
    }
    if item.created_at > 0:
        fields["提交时间"] = item.created_at
    if item.prototype:
        fields["原型/截图"] = item.prototype
    if item.source_url:
        fields["工单来源"] = item.source_url
    return fields


def stable_client_token(source_id: str) -> str:
    digest = bytearray(hashlib.sha256(("fts-requirement/" + source_id).encode()).digest()[:16])
    digest[6] = (digest[6] & 0x0F) | 0x40
    digest[8] = (digest[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(digest)))


class BitableClient:
    def __init__(self, app_id: str, app_secret: str, request: Callable[..., dict[str, Any]] | None = None):
        self.app_id = app_id
        self.app_secret = app_secret
        self._request = request or self._http_request
        self._token: str | None = None

    def token(self) -> str:
        if self._token:
            return self._token
        response = self._request("POST", "/auth/v3/tenant_access_token/internal", {
            "app_id": self.app_id, "app_secret": self.app_secret,
        }, None)
        token = response.get("tenant_access_token")
        if not token:
            raise RuntimeError("未获取到飞书应用令牌")
        self._token = token
        return token

    def _call(self, method: str, path: str, body: dict[str, Any] | None = None, query: dict[str, Any] | None = None):
        query_text = urllib.parse.urlencode(query or {})
        return self._request(method, path + ("?" + query_text if query_text else ""), body, self.token())

    @staticmethod
    def _http_request(method: str, path: str, body: dict[str, Any] | None, token: str | None):
        url = API_BASE + path
        data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
        headers = {"Content-Type": "application/json", "Authorization": "Bearer " + token} if token else {"Content-Type": "application/json"}
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers, method=method), timeout=15) as response:
                result = json.loads(response.read())
        except (urllib.error.HTTPError, urllib.error.URLError, ValueError) as exc:
            raise RuntimeError("飞书多维表格请求失败") from exc
        if result.get("code") != 0:
            raise RuntimeError("飞书多维表格接口返回错误：" + str(result.get("msg", "unknown")))
        return result.get("data") or result

    def create_base(self, name: str) -> dict[str, Any]:
        return self._call("POST", "/bitable/v1/apps", {"name": name})

    def create_table(self, app_token: str, name: str = TABLE_NAME) -> dict[str, Any]:
        return self._call("POST", f"/bitable/v1/apps/{app_token}/tables", {
            "table": {"name": name, "default_view_name": "全部需求"},
        })

    def list_fields(self, app_token: str, table_id: str) -> list[dict[str, Any]]:
        data = self._call("GET", f"/bitable/v1/apps/{app_token}/tables/{table_id}/fields", query={"page_size": 100})
        return data.get("items", [])

    def create_field(self, app_token: str, table_id: str, spec: dict[str, Any]) -> dict[str, Any]:
        return self._call("POST", f"/bitable/v1/apps/{app_token}/tables/{table_id}/fields", spec,
                          {"client_token": stable_client_token("field/" + spec["field_name"])})

    def ensure_fields(self, app_token: str, table_id: str) -> None:
        existing = {field.get("field_name") for field in self.list_fields(app_token, table_id)}
        for spec in FIELD_SPECS:
            if spec["field_name"] not in existing:
                self.create_field(app_token, table_id, spec)

    def create_record(self, app_token: str, table_id: str, item: Requirement) -> dict[str, Any]:
        return self._call("POST", f"/bitable/v1/apps/{app_token}/tables/{table_id}/records",
                          {"fields": record_fields(item)}, {"client_token": stable_client_token(item.source_id)})


class RequirementSink:
    def __init__(self, client: BitableClient):
        self.client = client
        self.seen: set[str] = set()

    def append(self, app_token: str, table_id: str, item: Requirement) -> str:
        if item.source_id in self.seen:
            return "duplicate"
        self.client.create_record(app_token, table_id, item)
        self.seen.add(item.source_id)
        return "created"


def configure_table(client: BitableClient, target: dict[str, str] | None = None) -> dict[str, str]:
    if target and target.get("app_token") and target.get("table_id"):
        client.ensure_fields(target["app_token"], target["table_id"])
        return target
    base = client.create_base("FTS提需汇总")
    app = base.get("app") or base
    app_token = app.get("app_token") or app.get("token")
    if not app_token:
        raise RuntimeError("飞书创建多维表格未返回 app_token")
    table = client.create_table(app_token)
    table_info = table.get("table") or table
    table_id = table_info.get("table_id") or table_info.get("id")
    if not table_id:
        raise RuntimeError("飞书创建需求表未返回 table_id")
    client.ensure_fields(app_token, table_id)
    return {"app_token": app_token, "table_id": table_id}


def load_target() -> dict[str, str] | None:
    raw = os.getenv("FTS_FEISHU_REQUIREMENTS_TARGET", "").strip()
    if not raw:
        return None
    try:
        target = json.loads(raw)
        if not isinstance(target, dict):
            raise ValueError
        return target
    except (ValueError, TypeError):
        raise RuntimeError("FTS_FEISHU_REQUIREMENTS_TARGET 配置无效") from None


def handle_event(event: dict[str, Any], sink: RequirementSink, app_token: str, table_id: str) -> str:
    item = parse_event(event)
    if item is None:
        return "ignored"
    return sink.append(app_token, table_id, item)


def main(argv: list[str] | None = None) -> int:
    import argparse
    parser = argparse.ArgumentParser(description="把飞书工单事件写入 FTS 提需表")
    parser.add_argument("event_file", type=Path, nargs="?")
    parser.add_argument("--app-token")
    parser.add_argument("--table-id")
    parser.add_argument("--setup-only", action="store_true", help="只创建或校验需求表并输出目标配置")
    args = parser.parse_args(argv)
    app_id = os.environ["FTS_FEISHU_APP_ID"]
    app_secret = os.environ["FTS_FEISHU_APP_SECRET"]
    client = BitableClient(app_id, app_secret)
    target = configure_table(client, load_target())
    if args.setup_only:
        print(json.dumps(target, ensure_ascii=False, separators=(",", ":")))
        return 0
    if not args.event_file:
        parser.error("未提供 event_file，或使用 --setup-only")
    event = json.loads(args.event_file.read_text(encoding="utf-8"))
    result = handle_event(event, RequirementSink(client), args.app_token or target["app_token"], args.table_id or target["table_id"])
    print(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
