import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from relay import prepare


CONFIG = Path(".cloudflare/output/v1/workers/default/worker.config.json")
SCRIPT = Path(prepare.__file__)


class PrepareTest(unittest.TestCase):
    def stage(self, output, *extra, **changes):
        options = {
            "name": "reader-relay",
            "origin": "https://Reader.Example.Org:443",
            "hostname": "Proof.Example.Org",
            "namespace-id": "976132",
            "output": str(output),
        }
        options.update(changes)
        flags = [item for key, value in options.items() for item in (f"--{key}", value)]
        return subprocess.run([sys.executable, "-B", str(SCRIPT), *flags, *extra],
                              capture_output=True, text=True, check=False)

    def test_custom_staging_wires_fresh_worker(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "stage"
            result = self.stage(output, "--enable")
            self.assertEqual(result.returncode, 0, result.stderr)
            config = json.loads((output / CONFIG).read_text())
            self.assertEqual(config["name"], "reader-relay")
            self.assertEqual(config["env"], {
                "ALLOWED_ORIGIN": {"type": "text", "value": "https://reader.example.org"},
                "TURNSTILE_HOSTNAME": {"type": "text", "value": "proof.example.org"},
                "PER_IP": {"type": "rate-limit", "namespace": "976132", "simple": {"limit": 120, "period": 60}},
                "BUDGET": {"type": "durable-object", "worker": "reader-relay", "exportName": "DailyBudget"},
                "ENABLED": {"type": "text", "value": "yes"},
                "TURNSTILE_SECRET": {"type": "secret"},
                "SESSION_KEY": {"type": "secret"},
            })
            self.assertEqual(config["exports"], {"DailyBudget": {"type": "durable-object", "storage": "sqlite"}})
            bundle = (output / CONFIG).parent / "bundle/worker.mjs"
            self.assertEqual(bundle.read_bytes(), SCRIPT.with_name("worker.mjs").read_bytes())

    def test_legacy_config_preserves_bindings_and_disabled_default(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            prepare.prepare(False, output=output)
            config = json.loads((output / CONFIG).read_text())
            self.assertEqual(config["name"], "dala-page-relay")
            self.assertEqual(config["env"], {
                "PER_IP": {"type": "rate-limit", "namespace": "718269345", "simple": {"limit": 120, "period": 60}},
                "BUDGET": {"type": "durable-object", "worker": "dala-page-relay", "exportName": "DailyBudget"},
                "ENABLED": {"type": "text", "value": "no"},
                "TURNSTILE_SECRET": {"type": "secret"},
                "SESSION_KEY": {"type": "secret"},
            })

    def test_invalid_or_conflicting_custom_staging_creates_no_project(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            for key, value in [
                ("name", "../relay"), ("hostname", "https://proof.example.org"),
                ("origin", "http://reader.example.org"), ("origin", "https://reader.example.org/path"),
                ("origin", "https://fake@reader.example.org"), ("namespace-id", "abc"),
            ]:
                with self.subTest(key=key, value=value):
                    self.assertEqual(self.stage(output, **{key: value}).returncode, 2)
                    self.assertFalse((output / ".cloudflare").exists())
            incomplete = subprocess.run([sys.executable, "-B", str(SCRIPT), "--output", str(output)],
                                        capture_output=True, text=True, check=False)
            self.assertEqual(incomplete.returncode, 2)
            (output / "keep").write_text("leave intact")
            self.assertEqual(self.stage(output).returncode, 2)
            self.assertEqual((output / "keep").read_text(), "leave intact")
            self.assertFalse((output / ".cloudflare").exists())
            self.assertEqual(self.stage(prepare.WORK).returncode, 2)
