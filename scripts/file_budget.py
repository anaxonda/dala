"""Transport-only caps for the optional, explicitly enabled OpenRouter comparison."""

import fcntl
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

MODELS = {25: "openai/gpt-6-luna", 26: "google/gemini-2.5-flash-lite",
          27: "openai/gpt-4o-mini", 28: "openai/gpt-6-luna", 29: "openai/gpt-6-luna"}
ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"


def enable(work, out, env_file):
    from dotenv import dotenv_values

    key = dotenv_values(env_file).get("OPENROUTER_API_KEY")
    if not key:
        raise ValueError("No OpenRouter key supplied")
    # Use one persistent ledger across retries. Never write any request body or key.
    hook = work / "hook"
    hook.mkdir()
    (hook / "sitecustomize.py").write_text(
        "import os\ntry:\n    from file_budget import install_python\n    install_python()\n"
        "except BaseException:\n    os._exit(78)\n"
    )
    scripts = Path(__file__).resolve().parent
    os.environ.update(OPENROUTER_API_KEY=key, DALA_PAID_LEDGER=str(out / "spend.jsonl"),
                      PYTHONPATH=os.pathsep.join([str(hook), str(scripts)]))


def ledger(event):
    with open(os.environ["DALA_PAID_LEDGER"], "a+") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        stream.seek(0)
        history = [json.loads(line) for line in stream]
        # Keep every unreported request at its full ceiling, even if it failed.
        billed = [r["cost"] for r in history if "cost" in r]
        outstanding = sum("reserved" in r for r in history) - len(billed)
        if "reserved" in event and sum(billed) + (outstanding + 1) * .0062 > .15:
            raise ValueError("Paid request limit reached")
        stream.write(json.dumps(event) + "\n")
        stream.flush()


def capped(body):
    if body.get("model") not in MODELS.values() or len(json.dumps(body).encode()) > 14000:
        raise ValueError("Unexpected translation model or input length")
    # Allow 16k prompt tokens including chat overhead and 3k response tokens.
    # (16000 * 0.20 + 3000 * 1) / 1e6 = $0.0062 per reservation.
    ledger({"reserved": .0062})
    return dict(body, max_tokens=3000, provider={
        "allow_fallbacks": False, "require_parameters": os.getenv("DALA_PARITY_STRICT") != "0",
        "max_price": {"prompt": .2, "completion": 1},
    })


def account(data):
    cost = data.get("usage", {}).get("cost")
    if isinstance(cost, (int, float)):
        ledger({"cost": cost})


def install_routes(context):
    def guard(route):
        request = route.request
        if request.method == "OPTIONS":
            return route.continue_()
        if request.url != ENDPOINT or request.method != "POST":
            return route.abort()
        try:
            payload = capped(request.post_data_json)
        except ValueError:
            return route.abort()
        # Keep browser CORS enforcement. Observe the real response separately.
        route.continue_(post_data=json.dumps(payload))

    def observe(response):
        if response.url == ENDPOINT and response.request.method == "POST" and response.ok:
            account(response.json())

    context.route("https://openrouter.ai/**", guard)
    context.on("response", observe)


def install_python():
    import aiohttp

    original = aiohttp.ClientSession._request

    async def guarded(self, method, url, **kwargs):
        host = urlsplit(str(url)).hostname
        if host == "translate.googleapis.com":
            raise ValueError("Google translation disabled")
        if host != "openrouter.ai":
            return await original(self, method, url, **kwargs)
        if str(url) != ENDPOINT or method != "POST":
            raise ValueError("Unexpected provider path")
        kwargs["headers"] = {k: v for k, v in kwargs["headers"].items()
                             if k.lower() not in {"http-referer", "referer", "x-title"}}
        kwargs["json"] = capped(kwargs["json"])
        response = await original(self, method, url, **kwargs)
        ledger({"master_status": response.status})
        if response.status == 200:
            account(await response.json())
        return response

    aiohttp.ClientSession._request = guarded
