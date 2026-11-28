from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
import json
import unicodedata

from mac_renderer_exit import collect_exit, match_report


NOW = datetime(2026, 11, 28, 20, 0, tzinfo=timezone.utc)
NAME = '띠로리 Studio Helper (Renderer)'


def report(**overrides):
    metadata = {'bug_type': '309', 'timestamp': NOW.isoformat()}
    details = {'procName': unicodedata.normalize('NFD', NAME), 'pid': 42, 'parentPid': 40,
               'exception': {'type': 'EXC_BREAKPOINT', 'signal': 'SIGTRAP'},
               'termination': {'namespace': 'SIGNAL', 'code': 5}, 'procPath': '/private/path',
               'translated': True, **overrides}
    return (json.dumps(metadata) + '\n' + json.dumps(details)).encode()


class RendererExitTest(TestCase):
    def test_matching_report_uses_pid_name_and_capture_time(self):
        start, end = NOW - timedelta(seconds=1), NOW + timedelta(seconds=1)
        expected = match_report(report(), [42], NAME, start, end)
        self.assertEqual(expected['exception']['signal'], 'SIGTRAP')
        self.assertEqual(expected['termination']['code'], 5)
        self.assertNotIn('procPath', expected)
        self.assertIsNone(match_report(report(pid=420), [42], NAME, start, end))
        self.assertIsNone(match_report(report(procName='Unrelated process'), [42], NAME, start, end))
        self.assertIsNone(match_report(report(captureTime=(end + timedelta(seconds=1)).isoformat()),
                                       [42], NAME, start, end))

    def test_success_with_live_renderer_does_not_query_system(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'trace'
            trace = [{'kind': 'trace-start', 'rootPid': 40},
                     {'kind': 'processes', 'app': [{'pid': 42, 'role': 'renderer', 'state': 'R<'}]}]
            path.write_text('\n'.join(map(json.dumps, trace)))
            with mock.patch('mac_renderer_exit.system_events') as log:
                result = collect_exit(path, NAME, ({}, []), NOW, NOW, False, wait_seconds=0)
            log.assert_not_called()
            self.assertEqual(result['status'], 'no-renderer-exit-observed')
            self.assertEqual(result['rendererPids'], [42])

    def test_zombie_renderer_collects_only_new_report(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'trace'
            trace = [{'kind': 'trace-start', 'rootPid': 40},
                     {'kind': 'processes', 'app': [{'pid': 42, 'role': 'renderer', 'state': 'R<'}]},
                     {'kind': 'processes', 'app': [{'pid': 42, 'role': 'child', 'state': 'Z<'}]}]
            path.write_text('\n'.join(map(json.dumps, trace)))
            new = Path(directory) / 'renderer-new.ips'
            old = Path(directory) / 'renderer-old.ips'
            new.write_bytes(report())
            old.write_bytes(report(termination={'code': 9}))
            with mock.patch('mac_renderer_exit.report_files', return_value=({new: (2, 1), old: (1, 1)}, [])):
                with mock.patch('mac_renderer_exit.system_events', return_value={'status': 'queried'}) as log:
                    result = collect_exit(path, NAME, ({old: (1, 1)}, []), NOW, NOW, True, wait_seconds=0)
            log.assert_called_once()
            self.assertEqual(result['status'], 'matched-report')
            self.assertEqual(result['exitedRendererPids'], [42])
            self.assertEqual([item['termination']['code'] for item in result['reports']], [5])
