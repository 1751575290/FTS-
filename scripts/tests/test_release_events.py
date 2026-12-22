import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release_events as events


class ReleaseEvents(unittest.TestCase):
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
