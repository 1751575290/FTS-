import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deploy_test


def config(port=81):
    return SimpleNamespace(stdout=json.dumps({"services":{"web":{"ports":[{"published":str(port)}]}}}))


class DeploymentTest(unittest.TestCase):
    @patch("deploy_test.subprocess.run")
    @patch.dict("os.environ", FTS_NOTIFY_MODE="direct")
    def test_only_internal_even_with_old_external_pending(self, run):
        with patch("feishu.send") as notify:
            for pending in [{"EXTERNAL":"public", "INTERNAL":"internal"}, {}, {"EXTERNAL":"public"}]:
                run.side_effect = [config(), None, SimpleNamespace(stdout='{"status":"UP"}'),
                                   SimpleNamespace(stdout="fts-web:v2"), SimpleNamespace(stdout="fts-backend:v2"),
                                   SimpleNamespace(stdout=json.dumps(pending))] + [None]*len(pending)
                deploy_test.deploy("v2", "站内说明")
            self.assertEqual([c.args[0] for c in notify.call_args_list],["INTERNAL"])

    @patch("deploy_test.subprocess.run")
    def test_non_test_port_stops_before_deploy(self, run):
        run.return_value = config(80)
        with self.assertRaises(RuntimeError):
            deploy_test.deploy("v2", "更新")
        self.assertEqual(run.call_count, 1)

    @patch("deploy_test.subprocess.run")
    def test_wrong_image_never_publishes(self, run):
        run.side_effect = [config(), None, SimpleNamespace(stdout='{"status":"UP"}'),
                           SimpleNamespace(stdout="fts-web:v1")]
        with self.assertRaises(RuntimeError):
            deploy_test.deploy("v2", "更新")
        self.assertFalse(any("psql" in c.args[0] for c in run.call_args_list))

    @patch("deploy_test.subprocess.run")
    def test_success(self, run):
        run.side_effect = [config(), None, SimpleNamespace(stdout='{"status":"UP"}'),
                           SimpleNamespace(stdout="fts-web:v2"), SimpleNamespace(stdout="fts-backend:v2"), SimpleNamespace(stdout="{}")]
        deploy_test.deploy("v2", "新功能\n支持 '项目' 排序")
        commands = [call.args[0] for call in run.call_args_list]
        self.assertIn("up", commands[1])
        self.assertIn("http://127.0.0.1/health", commands[2])
        self.assertIn("psql", commands[-1])
        self.assertIn("version=v2", commands[-1])
        self.assertIn("body=新功能\n支持 '项目' 排序", commands[-1])
        self.assertNotIn("新功能", run.call_args.kwargs["input"])

    @patch("deploy_test.subprocess.run")
    def test_failed_deploy_never_publishes(self, run):
        run.side_effect = [config(), subprocess.CalledProcessError(1, "up")]
        with self.assertRaises(subprocess.CalledProcessError):
            deploy_test.deploy("v2", "更新")
        self.assertEqual(run.call_count, 2)

    @patch("deploy_test.time.sleep")
    @patch("deploy_test.subprocess.run")
    def test_down_never_publishes(self, run, sleep):
        run.side_effect = [config(), None] + [SimpleNamespace(stdout='{"status":"DOWN"}')] * 30
        with self.assertRaises(RuntimeError):
            deploy_test.deploy("v2", "更新")
        self.assertFalse(any("psql" in c.args[0] for c in run.call_args_list))
