"""Prepare a temporary cf prebuilt tree, with no account configuration or credentials in source."""
from base64 import b64encode
import json
import os
from pathlib import Path
import secrets
import shutil

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

WORK = Path("/tmp/dala-browser-scratch/page-relay")
NAME = "dala-page-relay-test"


def prepare():
    os.umask(0o077)
    WORK.mkdir(mode=0o700, exist_ok=True)
    out = WORK / ".cloudflare/output/v1"
    script = out / "workers/default"
    (script / "bundle").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).with_name("worker.mjs"), script / "bundle/worker.mjs")
    keyfile = WORK / "permit.pem"
    if not keyfile.exists():
        key = ec.generate_private_key(ec.SECP256R1())
        keyfile.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                              serialization.NoEncryption()))
    key = serialization.load_pem_private_key(keyfile.read_bytes(), password=None)
    public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    config = script / "worker.config.json"
    namespace = (json.loads(config.read_text())["env"]["PER_IP"]["namespace"] if config.exists()
                 else str(100000000 + secrets.randbelow(900000000)))
    (out / "config.json").write_text(json.dumps({"buildContext": {"isPreview": False}}))
    config.write_text(json.dumps(dict(
        name=NAME, compatibilityDate="2025-09-01", workersDev=True, previewUrls=False,
        observability={"enabled": False}, logpush=False,
        env=dict(PER_IP=dict(type="rate-limit", namespace=namespace, simple=dict(limit=180, period=60)),
                 VERIFIER=dict(type="text", value=b64encode(public).decode()),
                 TEST=dict(type="text", value="measurement"), TURNSTILE_SECRET=dict(type="secret")),
        manifest=dict(type="complete", mainModule="worker.mjs", modules={"worker.mjs": dict(type="esm")}),
    )))


if __name__ == "__main__":
    prepare()
