import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import feishu


class FeishuRouting(unittest.TestCase):
    @patch.dict(os.environ, {"FTS_FEISHU_TARGET":'{"app_id":"synthetic","name":"合成内群","chat_id":"oc_test"}',
                             "FTS_FEISHU_APP_SECRET":"fixture"}, clear=True)
    @patch("feishu.request")
    def test_scoped_target(self, request):
        request.side_effect = [{"tenant_access_token":"fixture"}, {"data":{"name":"合成内群"}}, {"code":0}]
        feishu.main_update("GitLab", "https://example.org/commit/abc")
        self.assertEqual(request.call_args.args[1]["receive_id"], "oc_test")
        with self.assertRaises(RuntimeError):
            feishu.send("EXTERNAL", "更新")

    @patch.dict(os.environ, {"FTS_FEISHU_APP_ID":"synthetic", "FTS_FEISHU_APP_SECRET":"fixture",
                             "FTS_FEISHU_INTERNAL_CHAT_ID":"oc_test", "FTS_FEISHU_INTERNAL_CHAT_NAME":"合成内群"},clear=True)
    @patch("feishu.request")
    def test_app_checks_group_before_send(self, request):
        request.side_effect = [{"tenant_access_token":"fixture"}, {"data":{"name":"别的群"}}]
        with self.assertRaises(RuntimeError):
            feishu.send("INTERNAL","更新")
        self.assertEqual(request.call_count,2)
        request.side_effect = [{"tenant_access_token":"fixture"}, {"data":{"name":"合成内群"}}, {"code":0}]
        feishu.send("INTERNAL","更新")
        self.assertEqual(request.call_args.args[1]["receive_id"],"oc_test")

    @patch("feishu.send")
    def test_main_only_internal(self, send):
        for source in ("GitHub", "GitLab"):
            feishu.main_update(source, "https://example.org/commit/abcd")
            group, text = send.call_args.args
            self.assertEqual(group, "INTERNAL")
            self.assertIn(source, text)
        self.assertEqual(send.call_count, 2)

    @patch("feishu.send")
    def test_test_release_separates_audiences(self, send):
        confirmed = []
        feishu.test_update("sha-private", {"INTERNAL":"内部说明", "EXTERNAL":"公开说明"}, confirmed.append)
        self.assertEqual(confirmed, ["INTERNAL","EXTERNAL"])
        internal, external = [call.args for call in send.call_args_list]
        self.assertEqual(internal[0], "INTERNAL")
        self.assertEqual(external[0], "EXTERNAL")
        self.assertIn("内部说明", internal[1])
        self.assertIn("公开说明", external[1])
        self.assertNotIn("内部", external[1])
        self.assertNotIn("sha-private", external[1])

    @patch("feishu.send", side_effect=[RuntimeError(), None])
    def test_partial_failure(self, send):
        confirmed = []
        with self.assertRaisesRegex(RuntimeError, "INTERNAL"):
            feishu.test_update("v1", {"INTERNAL":"内部", "EXTERNAL":"公开"}, confirmed.append)
        self.assertEqual(confirmed, ["EXTERNAL"])
        self.assertEqual(send.call_count, 2)

    @patch.dict(os.environ, {"FTS_FEISHU_INTERNAL_WEBHOOK":"https://example.com/not-a-hook"})
    def test_rejects_wrong_target(self):
        with self.assertRaises(RuntimeError):
            feishu.send("INTERNAL", "更新")
