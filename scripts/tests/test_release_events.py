import json
import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release_events as events


class ReleaseEvents(unittest.TestCase):
    @patch.dict(os.environ, FTS_TEST_ADDRESS="test.example.org", FTS_FEISHU_UPDATES_TARGET="fixture")
    def test_rollback_during_extra_group_failure_still_reaches_primary(self):
        with TemporaryDirectory() as tmp, patch.object(events, "STATE", Path(tmp) / "last"), \
                patch.object(events, "ready", return_value="v1") as ready, \
                patch.object(events, "highlights", return_value=[]), \
                patch.object(events, "send_internal", side_effect=[None, RuntimeError(), None]) as send, \
                patch.object(events.time, "sleep"):
            events.baseline()
            ready.return_value = "v2"
            ready.side_effect = ["v2","v2","v1","v1"]
            events.reconcile()
            self.assertEqual(send.call_count, 3)
            self.assertIn("切回", send.call_args.args[0])

    def test_update_only_group_skips_baseline_restart_and_rollback_and_retries_separately(self):
        with TemporaryDirectory() as tmp, patch.object(events, "STATE", Path(tmp) / "last"), \
                patch.object(events, "ready", return_value="v1") as ready, \
                patch.object(events, "highlights", return_value=["新功能"]), \
                patch.dict(os.environ, {"CREDENTIALS_DIRECTORY":tmp, "FTS_TEST_ADDRESS":"test.example.org",
                           "FTS_FEISHU_UPDATES_TARGET":'{"chat_id":"oc_b","name":"更新群"}'}, clear=True), \
                patch("feishu.request") as request:
            config = {"target":{"app_id":"test", "chat_id":"oc_a", "name":"主群"}, "secret":"fixture"}
            (Path(tmp) / "agent").write_text(json.dumps(config))
            attempts = []

            def transport(path, body, token=None):
                if path.startswith("/open-apis/auth/"):
                    return {"tenant_access_token":"fixture"}
                if path.startswith("/open-apis/im/v1/chats/"):
                    return {"data":{"name":"主群" if path.endswith("oc_a") else "更新群",
                                    "external":False, "chat_status":"normal"}}
                attempts.append(body)
                if body["receive_id"] == "oc_b" and len(attempts) == 2:
                    raise RuntimeError("临时故障")
                return {"code":0}

            request.side_effect = transport
            events.baseline()
            events.check(events.STATE, ready, events.notify)
            self.assertEqual(attempts, [])
            ready.return_value = "v2"
            with self.assertRaises(RuntimeError):
                events.check(events.STATE, ready, events.notify)
            events.check(events.STATE, ready, events.notify)
            events.check(events.STATE, ready, events.notify)
            ready.return_value = "v1"
            events.check(events.STATE, ready, events.notify)
            self.assertEqual([m["receive_id"] for m in attempts], ["oc_a","oc_b","oc_b","oc_a"])
            self.assertEqual(attempts[1]["uuid"], attempts[2]["uuid"])
            self.assertIn("游族财税FTS", attempts[0]["content"])
            self.assertIn("游族财税FTS", attempts[1]["content"])

    @patch.dict("os.environ", FTS_TEST_ADDRESS="test.example.org")
    def test_baseline_is_recorded_and_failed_notice_is_retriable(self):
        with TemporaryDirectory() as tmp, patch.object(events, "STATE", Path(tmp) / "last"), \
                patch.object(events, "ready", return_value="v1") as ready, \
                patch.object(events, "highlights", return_value=["旧改动"]) as read, \
                patch.object(events, "send_internal") as send:
            events.baseline()
            send.assert_not_called()
            read.return_value = ["支持明细导出", "旧改动"]
            ready.return_value = "v2"
            send.side_effect = RuntimeError
            with self.assertRaises(RuntimeError):
                events.notify("v2")
            send.side_effect = None
            events.notify("v2")
            self.assertIn("• 支持明细导出", send.call_args.args[0])
            self.assertNotIn("旧改动", send.call_args.args[0])
            with self.assertRaises(RuntimeError):
                events.notify("v3")
            self.assertEqual(send.call_count, 2)

    def test_missing_notes_do_not_reset_last_known_highlights(self):
        with TemporaryDirectory() as tmp, patch.object(events, "STATE", Path(tmp) / "last"):
            events.STATE.write_text("v2")
            self.assertEqual(events.description("v3", ["本次更新", "较早更新"],
                                                  {"v1":["较早更新"], "v2":[]}), "• 本次更新")

    def test_new_release_only_describes_new_highlights(self):
        with TemporaryDirectory() as tmp:
            state = Path(tmp) / "last"
            state.write_text("v1")
            with patch.object(events, "STATE", state):
                previous = {}
                rows = ["费用率同比", "支持排序"]
                self.assertIn("费用率同比", events.description("v2", rows, previous))
                previous["v2"] = rows
                state.write_text("v2")
                rows = ["上线消息", "费用率同比", "支持排序"]
                self.assertEqual(events.description("v3", rows, previous), "• 上线消息")
                previous["v3"] = rows
                state.write_text("v3")
                self.assertNotIn("上线消息", events.description("v4", rows, previous))
                self.assertIn("切回", events.description("v2", rows, previous))

    @patch("release_events.subprocess.run")
    def test_missing_or_invalid_notes_do_not_block(self, run):
        run.return_value.returncode = 1
        self.assertEqual(events.highlights(), [])
        run.return_value.returncode = 0
        run.return_value.stdout = '["费用率同比", 123]'
        self.assertEqual(events.highlights(), [])
        run.return_value.stdout = '["费用率同比"]'
        self.assertEqual(events.highlights(), ["费用率同比"])

    def test_complete_set(self):
        images = ["fts-test-web:v2", "fts-test-backend:v2", "fts-test-backend:v2"]
        self.assertEqual(events.revision(images), "v2")
        for wrong in [images[:2], images[:2]+["fts-test-backend:v1"], ["other:v2"]+images[1:]]:
            self.assertIsNone(events.revision(wrong))

    def test_confirm_then_deduplicate(self):
        with TemporaryDirectory() as tmp:
            state = Path(tmp) / "last"
            send = Mock()
            events.check(state, lambda:"v1", send, baseline=True)
            events.check(state, lambda:"v1", send)
            send.assert_not_called()
            send.side_effect = RuntimeError
            with self.assertRaises(RuntimeError):
                events.check(state, lambda:"v2", send)
            self.assertEqual(state.read_text(), "v1")
            send.side_effect = None
            events.check(state, lambda:"v2", send)
            events.check(state, lambda:"v2", send)
            self.assertEqual(send.call_count, 2)
            self.assertEqual(state.read_text(), "v2")

    def test_not_ready_never_sends(self):
        with TemporaryDirectory() as tmp:
            state = Path(tmp) / "last"
            state.write_text("v1")
            send = Mock()
            self.assertFalse(events.check(state, lambda:None, send))
            send.assert_not_called()
