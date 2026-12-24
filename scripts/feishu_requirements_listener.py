"""Long-connection listener that turns Feishu work orders into FTS records.

The optional ``lark-oapi`` dependency is imported only when the listener is
started.  Parsing and the Bitable client remain in ``feishu_requirements`` so
they can be tested without a Feishu connection.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
import sys
from typing import Any, Callable

# Make direct execution (`python scripts/feishu_requirements_listener.py`) work
# without requiring callers to set PYTHONPATH.
sys.path.insert(0, str(Path(__file__).resolve().parent))

from feishu_requirements import (
    BitableClient,
    RequirementSink,
    configure_table,
    handle_event,
    load_target,
)


LOGGER = logging.getLogger("fts.feishu_requirements")


def event_to_dict(data: Any, marshal: Callable[[Any], str] | None = None) -> dict[str, Any]:
    """Convert an SDK event model (or a test dictionary) into a plain mapping."""
    if isinstance(data, dict):
        return data
    if isinstance(data, str):
        value = json.loads(data)
        if not isinstance(value, dict):
            raise ValueError("飞书事件必须是对象")
        return value
    if marshal:
        value = json.loads(marshal(data))
        if isinstance(value, dict):
            return value
    for method_name in ("model_dump", "dict"):
        method = getattr(data, method_name, None)
        if callable(method):
            value = method()
            if isinstance(value, dict):
                return value
    raise TypeError("无法把飞书事件转换为对象")


def chat_id(event: dict[str, Any]) -> str:
    return str(((event.get("event") or {}).get("message") or {}).get("chat_id") or "")


def configured_chat_ids(value: str | None = None) -> set[str]:
    raw = value if value is not None else os.getenv("FTS_FEISHU_REQUIREMENTS_CHAT_ID", "")
    return {item.strip() for item in raw.split(",") if item.strip()}


def make_handler(sink: RequirementSink, app_token: str, table_id: str,
                 marshal: Callable[[Any], str] | None = None,
                 allowed_chat_ids: set[str] | None = None) -> Callable[[Any], None]:
    """Build the SDK callback with logging and failure isolation."""
    def handle(data: Any) -> None:
        try:
            event = event_to_dict(data, marshal)
            if allowed_chat_ids and chat_id(event) not in allowed_chat_ids:
                LOGGER.info("忽略未在提需白名单中的会话: %s", chat_id(event) or "unknown")
                return
            result = handle_event(event, sink, app_token, table_id)
            LOGGER.info("提需事件处理结果: %s", result)
        except ValueError as exc:
            LOGGER.warning("跳过格式不完整的提需工单: %s", exc)
        except Exception:
            LOGGER.exception("提需工单写入失败，等待飞书重投")
            raise
    return handle


def main() -> None:
    try:
        import lark_oapi as lark
    except ImportError as exc:
        raise SystemExit("未安装 lark-oapi，请先执行 pip install -r scripts/requirements.txt") from exc

    logging.basicConfig(level=os.getenv("FTS_LOG_LEVEL", "INFO"))
    app_id = os.getenv("FTS_FEISHU_REQUIREMENTS_APP_ID") or os.getenv("FTS_FEISHU_APP_ID")
    app_secret = os.getenv("FTS_FEISHU_REQUIREMENTS_APP_SECRET") or os.getenv("FTS_FEISHU_APP_SECRET")
    if not app_id or not app_secret:
        raise SystemExit("缺少 FTS_FEISHU_APP_ID / FTS_FEISHU_APP_SECRET")

    client = BitableClient(app_id, app_secret)
    target = load_target()
    if not target or not target.get("app_token") or not target.get("table_id"):
        raise SystemExit("缺少 FTS_FEISHU_REQUIREMENTS_TARGET，请先运行 feishu_requirements.py --setup-only")
    target = configure_table(client, target)
    sink = RequirementSink(client)
    handler = make_handler(sink, target["app_token"], target["table_id"], lark.JSON.marshal,
                          configured_chat_ids())
    event_handler = (
        lark.EventDispatcherHandler.builder("", "")
        .register_p2_im_message_receive_v1(handler)
        .build()
    )
    LOGGER.info("FTS 提需监听已启动，目标表 %s/%s", target["app_token"], target["table_id"])
    lark.ws.Client(app_id, app_secret, event_handler=event_handler,
                   log_level=lark.LogLevel.INFO).start()


if __name__ == "__main__":
    main()
