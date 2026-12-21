"""Stage the public relay as a prebuilt cf project. Secrets are supplied separately."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil

WORK = Path("/tmp/dala-browser-scratch/relay-public")
NAME = "dala-page-relay"
NAMESPACE = "718269345"


def hostname(value):
    value = value.lower()
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    if len(value) > 253 or not re.fullmatch(rf"{label}(?:\.{label})+", value) or value.split(".")[-1].isdigit():
        raise argparse.ArgumentTypeError("expected a DNS hostname without a scheme, port or path")
    return value


def reader_origin(value):
    match = re.fullmatch(r"https://([^:/?#]+)(?::([1-9][0-9]{0,4}))?", value)
    if not match:
        raise argparse.ArgumentTypeError("expected an HTTPS origin without credentials, path, query or fragment")
    host = hostname(match[1])
    port = int(match[2]) if match[2] else 443
    if port > 65535:
        raise argparse.ArgumentTypeError("invalid origin port")
    return f"https://{host}" if port == 443 else f"https://{host}:{port}"


def worker_name(value):
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", value):
        raise argparse.ArgumentTypeError("expected a lowercase worker name with letters, digits or hyphens")
    return value


def namespace_id(value):
    if not re.fullmatch(r"[1-9][0-9]{0,9}", value):
        raise argparse.ArgumentTypeError("expected a positive decimal namespace ID of up to 10 digits")
    return value


def prepare(enabled, *, name=NAME, origin=None, hostname=None, namespace=NAMESPACE, output=WORK):
    previous_umask = os.umask(0o077)
    try:
        stage(enabled, name, origin, hostname, namespace, output)
    finally:
        os.umask(previous_umask)


def stage(enabled, name, origin, hostname, namespace, output):
    if origin is not None:
        if output.is_symlink():
            raise ValueError("custom output must be a directory, not a symbolic link")
        output = output.resolve()
        production = WORK.resolve()
        if output == production or output in production.parents or production in output.parents:
            raise ValueError("custom output overlaps the existing relay staging directory")
        output.mkdir(parents=True, exist_ok=True)
        if any(output.iterdir()):
            raise ValueError("custom output must be empty")
        # Claim this tree before writing files. A concurrent invocation loses
        # here even if both processes observed the empty directory.
        (output / ".cloudflare").mkdir()
    out = output / ".cloudflare/output/v1"
    script = out / "workers/default"
    (script / "bundle").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).with_name("worker.mjs"), script / "bundle/worker.mjs")
    (out / "config.json").write_text(json.dumps({"buildContext": {"isPreview": False}}))
    config = dict(
        name=name, compatibilityDate="2025-09-01", workersDev=True, previewUrls=False,
        observability={"enabled": False}, logpush=False,
        exports=dict(DailyBudget=dict(type="durable-object", storage="sqlite")),
        env=dict(PER_IP=dict(type="rate-limit", namespace=namespace, simple=dict(limit=120, period=60)),
                 BUDGET=dict(type="durable-object", worker=name, exportName="DailyBudget"),
                 ENABLED=dict(type="text", value="yes" if enabled else "no"),
                 TURNSTILE_SECRET=dict(type="secret"), SESSION_KEY=dict(type="secret")),
        manifest=dict(type="complete", mainModule="worker.mjs", modules={"worker.mjs": dict(type="esm")}),
    )
    if origin is not None:
        config["env"]["ALLOWED_ORIGIN"] = dict(type="text", value=origin)
        config["env"]["TURNSTILE_HOSTNAME"] = dict(type="text", value=hostname)
    (script / "worker.config.json").write_text(json.dumps(config))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--enable", action="store_true")
    parser.add_argument("--name", type=worker_name)
    parser.add_argument("--origin", type=reader_origin)
    parser.add_argument("--hostname", type=hostname)
    parser.add_argument("--namespace-id", type=namespace_id)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    custom = (args.name, args.origin, args.hostname, args.namespace_id, args.output)
    if any(value is not None for value in custom):
        if any(value is None for value in custom):
            parser.error("custom staging requires --name, --origin, --hostname, --namespace-id and --output")
        try:
            prepare(args.enable, name=args.name, origin=args.origin, hostname=args.hostname,
                    namespace=args.namespace_id, output=args.output)
        except (ValueError, OSError) as error:
            parser.error(str(error))
    else:
        prepare(args.enable)
