"""Stage the public relay as a prebuilt cf project. Secrets are supplied separately."""
import argparse
import json
import os
from pathlib import Path
import shutil

WORK = Path("/tmp/dala-browser-scratch/relay-public")
NAME = "dala-page-relay"


def prepare(enabled):
    os.umask(0o077)
    out = WORK / ".cloudflare/output/v1"
    script = out / "workers/default"
    (script / "bundle").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).with_name("worker.mjs"), script / "bundle/worker.mjs")
    (out / "config.json").write_text(json.dumps({"buildContext": {"isPreview": False}}))
    config = dict(
        name=NAME, compatibilityDate="2025-09-01", workersDev=True, previewUrls=False,
        observability={"enabled": False}, logpush=False,
        exports=dict(DailyBudget=dict(type="durable-object", storage="sqlite")),
        env=dict(PER_IP=dict(type="rate-limit", namespace="718269345", simple=dict(limit=120, period=60)),
                 BUDGET=dict(type="durable-object", worker=NAME, exportName="DailyBudget"),
                 ENABLED=dict(type="text", value="yes" if enabled else "no"),
                 TURNSTILE_SECRET=dict(type="secret"), SESSION_KEY=dict(type="secret")),
        manifest=dict(type="complete", mainModule="worker.mjs", modules={"worker.mjs": dict(type="esm")}),
    )
    (script / "worker.config.json").write_text(json.dumps(config))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--enable", action="store_true")
    prepare(parser.parse_args().enable)
