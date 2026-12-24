import json
import os
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import feishu_requirements as requirements
import feishu_requirements_listener as listener


class RequirementParsing(unittest.TestCase):
    def test_parses_labeled_work_order_and_preserves_requester_and_handler(self):
        event = {
            "header": {"event_id": "evt-001", "event_type": "im.message.receive_v1"},
            "event": {
                "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
                "message": {
                    "message_id": "om-001", "message_type": "text", "create_time": "1760000000000",
                    "content": json.dumps({"text": "类型：需求\n一级模块：费用管理\n二级模块：费用构成\n功能点：费用率趋势\n需求描述：展示费用率同比和环比\n优先级：P1\n处理人：张三"}, ensure_ascii=False),
                },
            },
        }
        item = requirements.parse_event(event)
        self.assertEqual(item.source_id, "om-001")
        self.assertEqual(item.requester, "ou_requester")
        self.assertEqual(item.handler, "张三")
        self.assertEqual(item.kind, "需求")
        self.assertEqual(item.priority, "P1")
        self.assertEqual(item.status, "待评审")
        self.assertEqual(item.description, "展示费用率同比和环比")

    def test_uses_first_line_as_title_for_unlabeled_message(self):
        event = {"header": {"event_id": "evt-002", "event_type": "im.message.receive_v1"}, "event": {
            "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
            "message": {"message_id": "om-002", "message_type": "text", "content": "{\"text\":\"新增税务趋势图\\n按月份展示税率变化\"}"},
        }}
        item = requirements.parse_event(event)
        self.assertEqual(item.title, "新增税务趋势图")
        self.assertEqual(item.description, "按月份展示税率变化")

    def test_missing_message_time_stays_missing_instead_of_being_invented(self):
        event = {"header": {"event_id": "evt-003"}, "event": {
            "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
            "message": {"message_id": "om-003", "message_type": "text",
                         "content": "功能点：补充人数趋势\n需求描述：按月展示人数"},
        }}
        self.assertEqual(requirements.parse_event(event).created_at, 0)

    def test_preserves_explicit_handling_state(self):
        event = {"header": {"event_id": "evt-005"}, "event": {
            "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
            "message": {"message_id": "om-005", "message_type": "text",
                         "content": "功能点：已修复问题\n需求描述：回填处理状态\n是否处理：已处理"},
        }}
        item = requirements.parse_event(event)
        self.assertEqual(item.handled, "已处理")
        self.assertEqual(requirements.record_fields(item)["是否处理"], "已处理")

    def test_ignores_bot_and_non_text_events(self):
        for sender_type, message_type in (("bot", "text"), ("user", "image")):
            event = {"header": {"event_id": "evt-x", "event_type": "im.message.receive_v1"}, "event": {
                "sender": {"sender_id": {"open_id": "ou_x"}, "sender_type": sender_type},
                "message": {"message_id": "om-x", "message_type": message_type, "content": "{\"text\":\"x\"}"},
            }}
            self.assertIsNone(requirements.parse_event(event))


class BitableRecords(unittest.TestCase):
    def test_record_fields_match_work_order_sheet_columns(self):
        item = requirements.Requirement(
            source_id="om-001", title="费用率趋势", kind="需求", parent_module="费用管理",
            child_module="费用构成", description="展示同比", priority="P1", requester="ou_a",
            handler="张三", source_url="https://example.test/ticket/om-001",
        )
        fields = requirements.record_fields(item)
        self.assertEqual(fields["功能点"], "费用率趋势")
        self.assertEqual(fields["一级模块"], "费用管理")
        self.assertEqual(fields["提需人"], "ou_a")
        self.assertEqual(fields["处理人"], "张三")
        self.assertEqual(fields["需求状态"], "待评审")
        self.assertEqual(fields["工单来源"], "https://example.test/ticket/om-001")

    def test_sink_is_idempotent_by_event_id(self):
        client = Mock(spec=requirements.BitableClient)
        sink = requirements.RequirementSink(client)
        item = requirements.Requirement(source_id="om-001", title="费用率趋势")
        self.assertEqual(sink.append("app", "tbl", item), "created")
        self.assertEqual(sink.append("app", "tbl", item), "duplicate")
        client.create_record.assert_called_once()

    def test_record_request_uses_stable_client_token_for_retry(self):
        calls = []

        def request(method, path, body, token):
            calls.append((method, path, body, token))
            return {"tenant_access_token": "t"} if path.startswith("/auth/") else {"record": {}}

        client = requirements.BitableClient("app", "secret", request=request)
        client.create_record("base", "table", requirements.Requirement(source_id="om-001", title="需求"))
        client.create_record("base", "table", requirements.Requirement(source_id="om-001", title="需求"))
        record_calls = [call for call in calls if "/records" in call[1]]
        self.assertEqual(len(record_calls), 2)
        self.assertEqual(record_calls[0][1], record_calls[1][1])
        self.assertIn("client_token=" + requirements.stable_client_token("om-001"), record_calls[0][1])


class SchemaSetup(unittest.TestCase):
    def test_schema_contains_two_people_as_text_and_operational_status(self):
        fields = {field["field_name"]: field for field in requirements.FIELD_SPECS}
        for name in ("功能点", "需求描述", "优先级", "需求状态", "提需人", "处理人", "工单来源"):
            self.assertIn(name, fields)
        self.assertEqual(fields["提需人"]["type"], 1)
        self.assertEqual(fields["处理人"]["type"], 1)
        self.assertIn("待评审", [option["name"] for option in fields["需求状态"]["property"]["options"]])


class Listener(unittest.TestCase):
    def test_event_to_dict_accepts_json_and_callback_writes_once(self):
        client = Mock(spec=requirements.BitableClient)
        sink = requirements.RequirementSink(client)
        callback = listener.make_handler(sink, "app", "table")
        event = {"header": {"event_id": "evt-004", "event_type": "im.message.receive_v1"}, "event": {
            "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
            "message": {"message_id": "om-004", "message_type": "text",
                         "content": "功能点：新增税务趋势\n需求描述：按月展示税率"},
        }}
        callback(json.dumps(event, ensure_ascii=False))
        callback(event)
        client.create_record.assert_called_once()

    def test_callback_can_limit_intake_to_configured_chats(self):
        client = Mock(spec=requirements.BitableClient)
        sink = requirements.RequirementSink(client)
        callback = listener.make_handler(sink, "app", "table", allowed_chat_ids={"oc_allowed"})
        event = {"header": {"event_id": "evt-006", "event_type": "im.message.receive_v1"}, "event": {
            "sender": {"sender_id": {"open_id": "ou_requester"}, "sender_type": "user"},
            "message": {"message_id": "om-006", "chat_id": "oc_other", "message_type": "text",
                         "content": "功能点：不应写入\n需求描述：会话不在白名单"},
        }}
        callback(event)
        client.create_record.assert_not_called()


if __name__ == "__main__":
    unittest.main()
