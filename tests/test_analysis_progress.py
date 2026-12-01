"""Progress goes to stderr and must not change the analysis data contract."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class ProgressTests(unittest.TestCase):
    def test_real_export_progress_is_ordered_and_stdout_remains_json(self):
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, 'app.py').write_text('def a(): return 42\ndef b(): return a()\n')
            command = [sys.executable, '-I', '-B', str(root / 'vscode_export.py'), tmp]
            plain = subprocess.run(command, capture_output=True, text=True, check=True)
            tracked = subprocess.run(command + ['--progress'], capture_output=True, text=True, check=True)
            self.assertEqual(json.loads(plain.stdout), json.loads(tracked.stdout))
            events = [json.loads(line.removeprefix('KNITCODE_PROGRESS '))
                      for line in tracked.stderr.splitlines() if line.startswith('KNITCODE_PROGRESS ')]
            self.assertEqual([e['step'] for e in events], list(range(7)))
            self.assertTrue(all(e['total'] == 6 and e['text'] for e in events))
