import os
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import feishu


class FeishuRouting(unittest.TestCase):
    @patch("feishu.send")
    def test_github_push_uses_newest_three_distinct_summaries(self, send):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "push.json"
            messages = ["feat: 旧改动", "fix: 修复费用率", "fix: 修复费用率",
                        "feat: 新增项目排序", "ci: notifications\n\n更新说明：飞书通知展示更新点",
                        "Merge branch 'dev' into 'main'"]
            path.write_text(json.dumps({"commits": [{"message": m} for m in messages]}))
            feishu.ci_update({"GITHUB_ACTIONS":"true", "GITHUB_EVENT_PATH":str(path),
                              "GITHUB_SERVER_URL":"https://example.org", "GITHUB_REPOSITORY":"o/r",
                              "GITHUB_SHA":"abc"})
        group, text = send.call_args.args
        self.assertEqual(group, "INTERNAL")
        self.assertIn("• 飞书通知展示更新点\n• 新增项目排序\n• 修复费用率", text)
        self.assertEqual(text.count("修复费用率"), 1)
        self.assertNotIn("旧改动", text)
        self.assertNotIn("Merge branch", text)
        self.assertTrue(text.endswith("https://example.org/o/r/commit/abc"))

    @patch("feishu.send")
    def test_gitlab_merge_uses_explicit_notes_only(self, send):
        feishu.ci_update({"GITLAB_CI":"true", "CI_PROJECT_URL":"https://example.org/r",
                          "CI_COMMIT_SHA":"abc", "CI_COMMIT_MESSAGE":
                          "Merge branch 'demo' into 'master'\n\n更新说明：费用率支持同比\n更新说明: 新增图表排序\n其他内部说明"})
        text = send.call_args.args[1]
        self.assertIn("• 费用率支持同比\n• 新增图表排序", text)
        self.assertNotIn("其他内部说明", text)
        self.assertIn("GitLab", text)
        self.assertTrue(text.endswith("https://example.org/r/-/commit/abc"))

    def test_brief_filters_mentions_links_and_trailers(self):
        self.assertEqual(feishu.brief(["<at user_id=\"all\">所有人</at>", "https://example.org",
                                       "Signed-off-by: 甲", "app_secret=fixture"]), "")
        self.assertLessEqual(len(feishu.brief(["字"*400])), 84)
        self.assertEqual(feishu.commit_notes("Merge branch 'x' into 'master'\n\n内部记录\n\nSee merge request a!1"), [])
        self.assertEqual(feishu.brief(["密码：示例", "联系人 13800000000", "销售费用 12,989.59 元"]), "")

    @patch("feishu.send")
    @patch("feishu.subprocess.check_output")
    def test_gitlab_push_range(self, log, send):
        log.return_value = "feat: 费用排序\0fix: 月度筛选\0"
        feishu.ci_update({"GITLAB_CI":"true", "CI_PROJECT_URL":"https://example.org/r",
                          "CI_COMMIT_SHA":"b"*40, "CI_COMMIT_BEFORE_SHA":"a"*40,
                          "CI_COMMIT_MESSAGE":"Merge branch 'demo' into 'master'\n\n内部信息"})
        self.assertIn("a"*40+".."+"b"*40, log.call_args.args[0])
        self.assertIn("• 费用排序\n• 月度筛选", send.call_args.args[1])
        self.assertNotIn("内部信息", send.call_args.args[1])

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
