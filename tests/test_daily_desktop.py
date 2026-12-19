"""Verify the original root and the atelier link without opening a real window."""
from contextlib import redirect_stdout, redirect_stderr
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import serve_asuna as daily


class DailyStartTests(unittest.TestCase):
    def run_entry(self, *options, existing=None):
        with patch.object(sys, 'argv', ['serve_asuna.py', '--port', '8938', *options]), \
                patch.object(daily.webbrowser, 'open') as opened, \
                patch.object(daily, 'PreviewServer') as server, \
                patch.object(daily.urllib.request, 'urlopen') as health, \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            if existing is not None:
                server.side_effect = OSError('busy')
                health.return_value = io.BytesIO(json.dumps(existing).encode())
            status = daily.main()
            if existing is not None:
                health.assert_called_once_with('http://127.0.0.1:8938/health.json', timeout=2)
            else:
                health.assert_not_called()
                server.return_value.server_close.assert_called_once_with()
            return status, opened

    healthy = dict(application='asuna-dongpen-preview', daily=True, version=daily.VERSION, conversation=True)

    def test_normal_launch_still_opens_the_root(self):
        for existing in (None, self.healthy):
            status, opened = self.run_entry(existing=existing)
            self.assertEqual(status, 0)
            opened.assert_called_once_with('http://127.0.0.1:8938/')

    def test_atelier_uses_daily_page_with_requested_camera_even_if_already_running(self):
        for existing in (None, self.healthy):
            status, opened = self.run_entry('--atelier', existing=existing)
            self.assertEqual(status, 0)
            opened.assert_called_once()
            loc = urlparse(opened.call_args.args[0])
            self.assertEqual((loc.scheme, loc.netloc, loc.path), ('http', '127.0.0.1:8938', '/'))
            self.assertEqual(parse_qs(loc.query), {'scene': ['atelier'], 'look': ['celeste'],
                             'view': ['bust'], 'panel': ['body'], 'focus': ['1']})

    def test_chat_uses_existing_daily_root_without_obscuring_chat(self):
        for existing in (None, self.healthy):
            status, opened = self.run_entry('--chat', existing=existing)
            self.assertEqual(status, 0)
            opened.assert_called_once_with(
                'http://127.0.0.1:8938/?scene=atelier&look=celeste&view=bust&focus=0&panel=closed')
            status, opened = self.run_entry('--chat', '--no-open', existing=existing)
            self.assertEqual(status, 0)
            opened.assert_not_called()

    def test_no_open_is_respected(self):
        for existing in (None, self.healthy):
            status, opened = self.run_entry('--atelier', '--no-open', existing=existing)
            self.assertEqual(status, 0)
            opened.assert_not_called()

    def test_other_service_and_old_version_do_not_open(self):
        for existing in ({}, dict(self.healthy, version='0.14.0'), dict(self.healthy, daily=False)):
            status, opened = self.run_entry('--atelier', existing=existing)
            self.assertEqual(status, 1)
            opened.assert_not_called()
