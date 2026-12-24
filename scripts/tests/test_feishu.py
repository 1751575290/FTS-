import os
import json
import subprocess
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import feishu


@patch("os.environ", {"FTS_FEISHU_TARGET":'{"app_id":"test","chat_id":"oc_a","name":"主群"}',
                         "FTS_FEISHU_APP_SECRET":"fixture",
                         "FTS_FEISHU_UPDATES_TARGET":'{"chat_id":"oc_b","name":"更新群"}'})
class UpdateRecipients(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        self.git("init", "-q")
        self.before = self.commit("frontend/src/example.ts", "one")
        self.after = self.commit("frontend/src/example.ts", "two")
        self.push = {"before": self.before, "after": self.after, "repository":{"default_branch":"main"},
                     "head_commit":{"message":"feat: 新功能"}}
        self.github = {"GITHUB_ACTIONS":"true", "GITHUB_EVENT_NAME":"push", "GITHUB_RUN_ATTEMPT":"1",
                       "GITHUB_REF":"refs/heads/main", "GITHUB_EVENT_PATH":str(self.repo / "event"),
                       "GITHUB_SERVER_URL":"https://example.org", "GITHUB_REPOSITORY":"o/r",
                       "GITHUB_SHA":self.after}
        self.gitlab = {"GITLAB_CI":"true", "CI_PROJECT_URL":"https://example.org",
                       "CI_PIPELINE_CREATED_AT":"2026-01-01T10:00:00Z", "CI_JOB_STARTED_AT":"2026-01-01T10:02:00Z",
                       "CI_COMMIT_MESSAGE":"更新说明：新功能", "CI_COMMIT_BEFORE_SHA":self.before,
                       "CI_COMMIT_SHA":self.after, "CI_COMMIT_REF_PROTECTED":"true",
                       "CI_DEFAULT_BRANCH":"master", "CI_COMMIT_BRANCH":"master", "CI_PIPELINE_SOURCE":"push"}
        self.messages = []
        self.group = {"name":"更新群", "chat_status":"normal", "external":False}
        mock = patch("feishu.request", self.request)
        mock.start()
        self.addCleanup(mock.stop)

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.repo), "-c", "user.name=Fixture",
                                       "-c", "user.email=test@example.org", *args], text=True).strip()

    def commit(self, path, text):
        file = self.repo / path
        file.parent.mkdir(exist_ok=True, parents=True)
        file.write_text(text)
        self.git("add", path)
        self.git("commit", "-q", "--allow-empty", "-m", "fixture")
        return self.git("rev-parse", "HEAD")

    def request(self, path, payload, token=None):
        if path.startswith("/open-apis/auth/"):
            return {"tenant_access_token":"fixture"}
        if path.startswith("/open-apis/im/v1/chats/"):
            return {"data": self.group if path.endswith("oc_b") else {"name":"主群"}}
        self.messages.append(payload)
        return {"code":0}

    def run_ci(self, env):
        Path(self.github["GITHUB_EVENT_PATH"]).write_text(json.dumps(self.push))
        cwd = Path.cwd()
        try:
            os.chdir(self.repo)
            feishu.ci_update(env)
        finally:
            os.chdir(cwd)

    def test_repository_push_reaches_primary_group_only(self):
        for env in (self.github, self.gitlab):
            self.run_ci(env)
        self.assertEqual([m["receive_id"] for m in self.messages], ["oc_a","oc_a"])
        self.assertIn("游族财税FTS", self.messages[0]["content"])
        self.assertNotIn("游族财税】", self.messages[0]["content"])

    def test_manual_retry_unprotected_branch_and_stale_events_never_reach_updates_group(self):
        for env in [dict(self.github, GITHUB_EVENT_NAME="workflow_dispatch"),
                    dict(self.github, GITHUB_RUN_ATTEMPT="2"), dict(self.github, GITHUB_REF="refs/heads/dev"),
                    dict(self.gitlab, CI_PIPELINE_SOURCE="web"), dict(self.gitlab, CI_COMMIT_REF_PROTECTED="false"),
                    dict(self.gitlab, CI_COMMIT_BRANCH="dev"), dict(self.gitlab, CI_COMMIT_BEFORE_SHA="0"*40),
                    dict(self.gitlab, CI_COMMIT_BEFORE_SHA=self.after),
                    dict(self.gitlab, CI_COMMIT_BEFORE_SHA=self.after, CI_COMMIT_SHA=self.before)]:
            self.run_ci(env)
        feishu.main_update("GitHub", "https://example.org")
        feishu.send("INTERNAL", "联调")
        self.assertTrue(all(m["receive_id"] == "oc_a" for m in self.messages))

    def test_gitlab_retry_never_reaches_test_release_group(self):
        self.run_ci(self.gitlab)
        self.run_ci(dict(self.gitlab, CI_JOB_STARTED_AT="2026-01-01T10:22:00Z"))
        self.run_ci(dict(self.gitlab, CI_JOB_STARTED_AT="2026-01-01T11:32:00Z"))
        self.run_ci(dict(self.gitlab, CI_JOB_STARTED_AT=""))
        self.assertEqual([m["receive_id"] for m in self.messages], ["oc_a"] * 4)

    def test_empty_or_config_push_skips_extra_group_only(self):
        for sha in (self.commit("frontend/src/example.ts","two"), self.commit("scripts/feishu.py","change"),
                    self.commit("compose.yaml","change")):
            self.push.update(before=self.after, after=sha)
            self.run_ci(dict(self.github, GITHUB_SHA=sha))
            self.run_ci(dict(self.gitlab, CI_COMMIT_BEFORE_SHA=self.after, CI_COMMIT_SHA=sha))
        self.assertEqual([m["receive_id"] for m in self.messages], ["oc_a"]*6)

    def test_explicit_silent_maintenance_skips_both_groups(self):
        self.push["head_commit"]["message"] = "chore: configure routing [skip notice]"
        self.run_ci(self.github)
        self.run_ci(dict(self.gitlab, CI_COMMIT_TITLE="chore: configure routing [skip notice]"))
        self.assertEqual(self.messages, [])

    def test_configuration_alone_is_quiet_but_mixed_changes_count(self):
        config = self.commit("backend/src/main/resources/application.yml", "example: true")
        mixed = self.commit("backend/src/main/java/Example.java", "class Example {}")
        for sha in (config, mixed):
            self.run_ci(dict(self.gitlab, CI_COMMIT_BEFORE_SHA=self.after, CI_COMMIT_SHA=sha))
        self.assertEqual([m["receive_id"] for m in self.messages], ["oc_a","oc_a"])

    def test_missing_history_does_not_block_primary(self):
        with patch("feishu.subprocess.run", side_effect=subprocess.TimeoutExpired("git", 15)):
            self.run_ci(self.github)
        self.assertEqual([m["receive_id"] for m in self.messages], ["oc_a"])

    def test_refuse_wrong_renamed_or_external_target(self):
        for invalid in [{"external":True}, {"name":"另一群"}, {"chat_status":"dissolved"}]:
            with patch.dict(self.group, invalid), self.assertRaises(RuntimeError):
                feishu.send_app("FTS_FEISHU_INTERNAL_", "测试服更新", "test/v1")
        self.assertEqual(self.messages, [])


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

    @patch("os.environ", {"FTS_FEISHU_TARGET":'{"app_id":"synthetic","name":"合成内群","chat_id":"oc_test"}',
                          "FTS_FEISHU_APP_SECRET":"fixture"})
    @patch("feishu.request")
    def test_scoped_target(self, request):
        request.side_effect = [{"tenant_access_token":"fixture"}, {"data":{"name":"合成内群"}}, {"code":0}]
        feishu.main_update("GitLab", "https://example.org/commit/abc")
        self.assertEqual(request.call_args.args[1]["receive_id"], "oc_test")
        with self.assertRaises(RuntimeError):
            feishu.send("EXTERNAL", "更新")

    @patch("os.environ", {"FTS_FEISHU_APP_ID":"synthetic", "FTS_FEISHU_APP_SECRET":"fixture",
                          "FTS_FEISHU_INTERNAL_CHAT_ID":"oc_test", "FTS_FEISHU_INTERNAL_CHAT_NAME":"合成内群"})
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
            self.assertIn("游族财税FTS", text)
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
        self.assertIn("游族财税FTS", internal[1])
        self.assertIn("游族财税FTS", external[1])

    @patch.dict(os.environ, {"FTS_FEISHU_UPDATES_TARGET": '{"chat_id":"oc_update","name":"更新群"}'})
    @patch("feishu.send_app")
    @patch("feishu.send")
    def test_test_release_can_reach_extra_group_with_release_id(self, send, send_app):
        confirmed = []
        feishu.test_update("v2", {"INTERNAL":"上线说明"}, confirmed.append, update_id="test/v2")
        send.assert_called_once()
        send_app.assert_called_once()
        self.assertEqual(send_app.call_args.args[0], "FTS_FEISHU_INTERNAL_")
        self.assertEqual(send_app.call_args.args[2], "test/v2")
        self.assertEqual(confirmed, ["INTERNAL"])

    @patch.dict(os.environ, {"FTS_FEISHU_UPDATES_TARGET": '{"chat_id":"oc_update","name":"更新群"}'})
    @patch("feishu.send_app", side_effect=RuntimeError("PMO暂不可用"))
    @patch("feishu.send")
    def test_test_release_still_sends_primary_when_extra_group_fails(self, send, send_app):
        confirmed = []
        with self.assertRaisesRegex(RuntimeError, "UPDATES"):
            feishu.test_update("v2", {"INTERNAL":"上线说明"}, confirmed.append, update_id="test/v2")
        send.assert_called_once()
        self.assertEqual(confirmed, ["INTERNAL"])

    @patch("feishu.send", side_effect=[RuntimeError(), None])
    def test_partial_failure(self, send):
        confirmed = []
        with self.assertRaisesRegex(RuntimeError, "INTERNAL"):
            feishu.test_update("v1", {"INTERNAL":"内部", "EXTERNAL":"公开"}, confirmed.append)
        self.assertEqual(confirmed, ["EXTERNAL"])
        self.assertEqual(send.call_count, 2)

    @patch("os.environ", {"FTS_FEISHU_INTERNAL_WEBHOOK":"https://example.com/not-a-hook"})
    def test_rejects_wrong_target(self):
        with self.assertRaises(RuntimeError):
            feishu.send("INTERNAL", "更新")
