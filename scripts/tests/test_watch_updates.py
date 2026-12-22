import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import watch_updates as w


class WatchTest(unittest.TestCase):
    def test_master_sends_once_on_change(self):
        state, send = {}, Mock()
        for sha in ["a", "a", None, "b", "b"]:
            w.observe(state, sha, send, stable=1)
        send.assert_called_once_with("b")

    def test_baseline_stability_and_retry(self):
        state, send = {}, Mock()
        for version in ["old", "new", None, "new"]:
            w.observe(state, version, send)
        send.assert_not_called()
        send.side_effect = RuntimeError
        with self.assertRaises(RuntimeError):
            w.observe(state, "new", send)
        send.side_effect = None
        w.observe(state, "new", send)
        w.observe(state, "new", send)
        self.assertEqual(send.call_count, 2)
        self.assertEqual(state["current"], "new")

    def test_wrong_site_or_down(self):
        html = '<title>FTS · 游族财税工作台</title><script src="/assets/index-abc.js"></script>'
        self.assertIsNone(w.version("DOWN", html, "date"))
        self.assertIsNone(w.version("UP", "other", "date"))
        self.assertNotEqual(w.version("UP", html, "date"), w.version("UP", html.replace("abc","xyz"), "date"))
        self.assertEqual(w.version("UP", html, "date"), w.version("UP", html, "later"))
        self.assertNotEqual(w.version("UP", html + "<!--fts-release:v1-->", ""),
                            w.version("UP", html + "<!--fts-release:v2-->", ""))
