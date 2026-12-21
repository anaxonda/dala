"""Headless live-publisher trial. Only Dala's own static files come from the local build."""

import argparse
from base64 import b64decode
from hashlib import sha1, sha256
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import tempfile
from time import monotonic
from urllib.parse import unquote, unquote_to_bytes, urlsplit

from file_browser import Browser, SITE
from file_diff import compare
import file_master
from parity_files import ROOT, SCRATCH, OUT, URLS, git, now, server

CORE = [n for n in range(1, 24) if n not in (11, 16)]
BASE = SITE.removesuffix("index.html")
SITE_DIR = ROOT / "web/build/site"
RESULTS = OUT / "bookmarklet"

# Observe the actual page fetch result. Never inject privileged response bytes
# into the publisher, the receiving site, or either book.
WATCH = """() => {
  window.trial = {fetched:{}, policies:[], loader:'not requested'}
  const trial = window.trial, fetch = window.fetch.bind(window)
  window.fetch = async (...args) => {
    const raw = args[0]?.url || args[0]
    if(typeof raw !== 'string') return fetch(...args)
    const url = new URL(raw, location.href).href
    try {
      const res = await fetch(...args)
      if(res.headers.get('content-type')?.startsWith('image/')) {
        trial.fetched[url] = res.ok && (await res.clone().blob()).size>0
      }
      return res
    } catch(error) {trial.fetched[url]=false; throw error}
  }
  for(const event of ['load','error']) document.addEventListener(event, e=>{
    if(e.target?.src==='https://anaxonda.github.io/dala/capture.js')
      trial.loader=event==='load'?'loaded':'blocked'
  },true)
  addEventListener('securitypolicyviolation',e=>{
    if(e.blockedURI?.includes('anaxonda.github.io') && e.effectiveDirective.startsWith('script'))
      trial.loader='CSP blocked'
    trial.policies.push([e.blockedURI,e.effectiveDirective])
  })
}"""
INVENTORY = """() => {
  const urls=new Set()
  function add(raw) {
    if(!raw || !URL.canParse(raw,document.baseURI)) return
    const url=new URL(raw,document.baseURI)
    if(/^https?:$/.test(url.protocol) && !url.username && !url.password) urls.add(url.href)
  }
  for(const node of document.querySelectorAll('img, picture source, video[poster], [data-bg], [data-background], [data-src]')){
    add(node.currentSrc)
    for(const name of ['src','data-original','data-original-src','data-src','data-lazy-src','data-url','data-bg','data-background','poster'])
      add(node.getAttribute(name))
    for(const name of ['srcset','data-srcset','data-lazy-srcset']){
      const set=node.getAttribute(name)||''
      for(const match of set.matchAll(/([^\\s,][^\\s]*)(?:\\s+[\\d.]+[wx])?\\s*(?:,|$)/g)) add(match[1].replace(/,+$/, ''))
    }
  }
  for(const node of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')) add(node.content)
  for(const node of document.querySelectorAll('article *,main *,[style],[role=img]')){
    const bg=getComputedStyle(node).backgroundImage
    for(const m of bg.matchAll(/url\\("([^"]+)"\\)/g)) add(m[1])
  }
  const inline = [...document.images].map(i=>i.currentSrc||i.src)
    .filter(src=>src.startsWith('data:image/') && src.length < 262144).slice(0,100)
  return {urls:[...urls], inline, ...window.trial}
}"""
PROBE = """async url => {
  try {
    const r=await fetch(url,{mode:'cors',credentials:'same-origin',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6500)})
    return r.ok && r.headers.get('content-type')?.startsWith('image/') && (await r.blob()).size>0
  } catch {return false}
}"""


def local_asset(route):
    name = urlsplit(route.request.url).path.removeprefix("/dala/") or "index.html"
    asset = SITE_DIR / name
    if asset.parent == SITE_DIR and asset.is_file():
        route.fulfill(path=asset, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})
    else:
        route.abort()


def run_master(checkout, profile, url, target):
    try:
        with file_master.Master(checkout, profile) as old:
            old.download(url, "default", target)
    except Exception as exc:
        print(str(exc).splitlines()[0][:140],flush=True)
        return type(exc).__name__ + ": master popup download failed"


def handoff(app, article, data, work):
    deadline = monotonic() + 150
    while not app.locator("#queue li").count():
        check = article.locator("[data-dala-check]")
        if check.count():
            data["handoff"] = "verification"
            data["loader"] = "not requested"
            raise RuntimeError(check.first.get_attribute("data-dala-check") or check.first.inner_text(timeout=2000))
        if monotonic() > deadline:
            raise TimeoutError("No page reached the queue")
        save = article.get_by_text("Save page for Dala", exact=True)
        if save.count() and data["handoff"] != "file":
            with article.expect_download(timeout=10000) as download:
                save.first.click(timeout=4000)
            temp = work / "capture.dala"
            download.value.save_as(temp)
            app.set_input_files("#file", temp)
            data["handoff"] = "file"
        button = article.get_by_role("button", name="Add to Dala", exact=True)
        if not button.count():
            button = article.get_by_role("button", name="Open Dala", exact=False)
        if button.count() and button.first.is_visible():
            button.first.click(timeout=3000)
            data["handoff"] = "popup retry"
        app.wait_for_timeout(300)
    if data["handoff"] == "pending":
        data["handoff"] = "window"
    with app.expect_download(timeout=120000) as event:
        app.locator("#download").click()
        app.wait_for_function("""()=> document.querySelector('#status').textContent &&
            !document.querySelector('#queue').hasAttribute('aria-busy')""", timeout=118000)
        if not app.locator("#status").inner_text().startswith("EPUB ready."):
            raise RuntimeError("Dala could not finish the book")
    return event.value


def classify(article, data, responses, work, master, selected=None):
    from bookmarklet_match import match
    inventory = article.evaluate(INVENTORY)
    data["loader"] = inventory.get("loader", "unknown")
    fetched = inventory.get("fetched", {})
    candidates = dict.fromkeys(inventory["urls"])
    policies = dict(inventory.get("policies", []))
    if any("anaxonda.github.io" in key and directive.startswith("script") for key, directive in inventory.get("policies", [])):
        data["loader"] = "CSP blocked"
    total = 0
    for i, (url, response) in enumerate(responses.items()):
        if url not in candidates and url not in fetched and response.request.resource_type != "image":
            continue
        candidates.setdefault(url)
        if total > 96 * 1024 * 1024:
            continue
        try:
            body = response.body()
        except Exception:
            continue
        if not body or len(body) > 12 * 1024 * 1024:
            continue
        total += len(body)
        path = work / f"asset-{i}"
        path.write_bytes(body)
        candidates[url] = path
    for url in fetched:
        if fetched[url]:
            candidates.setdefault(url)
    origin = article.evaluate("location.origin")
    inline = set()
    for src in inventory["inline"]:
        try:
            header, payload = src.split(",", 1)
            raw = unquote_to_bytes(payload)
            if header.endswith(";base64"):
                raw = b64decode(raw)
            inline.add("inline_svg_" + sha1(raw).hexdigest()[:12])
        except ValueError:
            continue
    results = []
    for image in match(master, candidates):
        if selected is not None and image["path"] not in selected:
            continue
        urls = image.pop("urls")
        best = {"category": "absent", "readable": False}
        if Path(image["path"]).stem in inline:
            image.update(method="inline digest", category="same", readable=True)
            results.append(image)
            continue
        for url in sorted(urls, key=lambda u: (urlsplit(u).netloc != urlsplit(origin).netloc, not fetched.get(u))):
            if url not in fetched:
                fetched[url] = bool(article.evaluate(PROBE, url))
            ok = fetched[url]
            parts = urlsplit(url)
            same = parts.scheme + "://" + parts.netloc == origin
            category = "same" if same else "cors" if ok else "blocked"
            if best["category"] == "absent" or ok or same:
                best = {"url": parts._replace(query="", fragment="").geturl(), "category": category,
                        "readable": ok, "policy": policies.get(url)}
            if ok:
                break
        results.append(dict(image, **best))
    return results


def measure(n, work, checkout, ref, pool):
    name = f"{n:02}"
    url = URLS[n][1]
    print(now(), name, url, flush=True)
    data = dict(url=url, master=ref, branch=git("rev-parse", "HEAD"), started=now(),
                loader="unknown", handoff="pending", images=[], stats={})
    data["build"] = {f: sha256((SITE_DIR / f).read_bytes()).hexdigest() for f in ("capture.js", "app.js")}
    result = work / "result"
    result.mkdir()
    master = result / "master.epub"
    new = result / "bookmarklet.epub"
    with Browser("bookmarklet", work / "profile") as browser:
        ctx = browser.context
        ctx.route(BASE + "**", local_asset)
        app = ctx.new_page()
        app.goto(SITE, wait_until="domcontentloaded")
        code = app.locator("#bookmark[href]").get_attribute("href")
        article = ctx.new_page()
        responses = {}

        def observe(response):
            if response.ok and response.url.startswith(("http:", "https:")) and (
                response.request.resource_type == "image" or
                response.headers.get("content-type", "").startswith("image/")
            ):
                responses[response.url] = response

        # A response with headers may still be streaming indefinitely. Only
        # inspect complete bodies. DOM candidates remain probeable either way.
        finished = set()
        article.on("requestfinished", lambda request: finished.add(request))
        article.on("response", observe)
        future = pool.submit(run_master, checkout, work / "popup", url, master)
        try:
            nav = article.goto(url, wait_until="domcontentloaded", timeout=35000)
            data["coop"] = nav.headers.get("cross-origin-opener-policy", "") if nav else ""
            article.evaluate(WATCH)
            article.evaluate(unquote(code.removeprefix("javascript:")))
            download = handoff(app, article, data, work)
            download.save_as(new)
            download.delete()
        except Exception as error:
            print(str(error).splitlines()[0][:180],flush=True)
            data["error"] = type(error).__name__ + " during " + data["handoff"]
            if data["handoff"] == "pending":
                data["handoff"] = "failed"
        while not future.done():
            app.wait_for_timeout(200)
        failure = future.result()
        if failure:
            data["error"] = failure
            try:
                data["loader"] = article.evaluate("window.trial?.loader || 'unknown'")
            except Exception:
                pass
        else:
            try:
                complete = {url: r for url, r in responses.items() if r.request in finished}
                data["images"] = classify(article, data, complete, work, master)
            except Exception as error:
                print(str(error).splitlines()[0][:180], flush=True)
                data["inventory_error"] = type(error).__name__
        data["finished"] = now()
    if new.exists() and master.exists():
        data["stats"] = compare(master, new, result / "diff.html")
    (result / "run.json").write_text(json.dumps(data, indent=2) + "\n")
    target = RESULTS / name
    target.mkdir(exist_ok=True)
    for filename in ["master.epub", "bookmarklet.epub", "diff.html", "run.json"]:
        path = result / filename
        if path.exists():
            shutil.move(path, target / filename)
        else:
            (target / filename).unlink(missing_ok=True)
    print(name, data["loader"], data["handoff"], data.get("error", ""),
          data["stats"].get("coverage"), [i["category"] for i in data["images"]], flush=True)


def recheck(n, work):
    """Revisit only unmatched assets, retaining the original EPUBs and handoff."""
    target = RESULTS / f"{n:02}"
    record = target / "run.json"
    data = json.loads(record.read_text())
    selected = {i["path"] for i in data["images"] if i["category"] == "absent"}
    if not selected:
        return
    assert data["url"] == URLS[n][1]
    with Browser("bookmarklet", work / "profile") as browser:
        article = browser.context.new_page()
        article.goto(data["url"], wait_until="domcontentloaded", timeout=45000)
        article.evaluate(WATCH)
        article.wait_for_timeout(2500)
        checked = classify(article, {}, {}, work, target / "master.epub", selected)
    updated = {i["path"]: dict(i, rechecked=now()) for i in checked if i["category"] != "absent"}
    data["images"] = [updated.get(i["path"], i) for i in data["images"]]
    record.write_text(json.dumps(data, indent=2) + "\n")
    print(n, len(updated), "resolved of", len(selected), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=int, choices=CORE, nargs="+")
    parser.add_argument("--report-only", action="store_true")
    parser.add_argument("--collect-only", action="store_true")
    parser.add_argument("--recheck", action="store_true", help="Reprobe unmatched URLs on a fresh publisher page")
    args = parser.parse_args()
    if args.report_only and args.collect_only:
        parser.error("Select one report mode")
    if not args.report_only:
        # Large Wikipedia jobs can exceed the normal smoke test budget.
        file_master.CONVERSION_TIMEOUT_SECONDS = 240
        for key in ("OPENROUTER_API_KEY", "DISPLAY", "WAYLAND_DISPLAY"):
            os.environ.pop(key, None)
        os.environ["BROWSER"] = "/bin/false"
        ref = git("rev-parse", "master^{commit}")
        RESULTS.mkdir(parents=True, exist_ok=True)
        SCRATCH.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=SCRATCH) as tmp, ThreadPoolExecutor(1) as pool:
            work = Path(tmp)
            os.environ["DALA_DEBUG_DIR"] = str(work / "debug")
            if args.recheck:
                if not args.rows:
                    parser.error("Specify --rows with --recheck")
                for n in args.rows:
                    with tempfile.TemporaryDirectory(dir=work) as folder:
                        recheck(n, Path(folder))
                return
            with server(work, ref) as checkout:
                for n in args.rows or CORE:
                    if shutil.disk_usage(ROOT).free < 5.5e9 or shutil.disk_usage(work).free < 600e6:
                        raise RuntimeError("Disk limit reached")
                    with tempfile.TemporaryDirectory(dir=work) as folder:
                        measure(n, Path(folder), checkout, ref, pool)
    if not args.collect_only:
        from bookmarklet_report import report
        report(ROOT)


if __name__ == "__main__":
    main()
