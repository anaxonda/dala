"""Headless paste UI trial. Run from the checkout with the existing Python environment."""
import argparse
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time
from urllib.parse import urlencode, urlsplit
from zipfile import ZipFile

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

from prepare import WORK, NAME

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from bookmarklet_live import BASE, CORE, local_asset
from file_browser import Browser
from parity_files import SCRATCH, URLS, Runner, git, now, server
import file_master

OUT = WORK / "results"
ORIGIN = "https://anaxonda.github.io"


def permit(address):
    # Single issuer for the whole test, shared by all browser contexts and restarts.
    parsed = urlsplit(address)
    if parsed.scheme not in ('http','https') or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Not a web address")
    if 'translate' in parsed.hostname and 'google' in parsed.hostname:
        raise ValueError("Excluded service")
    base = (WORK / 'endpoint').read_text().strip()
    if not re.fullmatch(r'https://' + NAME + r'\.[a-z0-9-]+\.workers\.dev', base):
        raise ValueError("Invalid test endpoint")
    day = datetime.now(timezone.utc).date().isoformat()
    with (WORK / ('counter-' + day)).open('a+') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        file.seek(0)
        n = len(file.read()) + 1
        if n > 600:
            raise ValueError("Daily request cap reached")
        file.write('.')
        file.flush()
    key = serialization.load_pem_private_key((WORK / 'permit.pem').read_bytes(), password=None)
    until = int(time.time() * 1000) + 60000
    data = f"{day}\n{n}\n{until}\n{address}".encode()
    der = key.sign(data, ec.ECDSA(hashes.SHA256()))
    sig = b''.join(i.to_bytes(32, 'big') for i in utils.decode_dss_signature(der))
    return base + '/?' + urlencode(dict(url=address, n=n, until=until, sig=b64encode(sig),
                                         proof=(WORK / 'proof').read_text().strip()))


# Only change network transport. Keep the actual form, queue, engine, and download.
TRANSPORT = """
if(location.origin === "https://anaxonda.github.io" && location.pathname.startsWith("/dala/")){
  const native=window.fetch.bind(window)
  window.fetch=async (input, init={})=>{
    const u=new URL(input.url || input,location.href)
    if(u.origin===location.origin || !/^https?:$/.test(u.protocol))return native(input,init)
    if(['hn.algolia.com','hacker-news.firebaseio.com'].includes(u.hostname)){
      await countDirect()
      return native(input,init)
    }
    const {endpoint,slot}=await issue(u.href)
    try {
      const r=await native(endpoint,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:init.signal})
      const h=r.headers
      await finish(slot,r.status,h.get('X-Relay-Source'),h.get('X-Relay-Error'),Number(h.get('X-Relay-Requests')),h.get('Content-Type'))
      // Do not pass the permit URL to extraction, the EPUB or the queue.
      const copy=new Response(r.body,{status:r.status,headers:{'Content-Type':h.get('Content-Type')||''}})
      const final=h.get('X-Relay-Final') || u.href
      Object.defineProperties(copy,{url:{value:final},redirected:{value:final!==u.href}})
      return copy
    } catch(err){
      await finish(slot,0,null,err.name,0)
      throw new Error('Relay unavailable')
    }
  }
}
"""


class Trial:
    def __init__(self, browser):
        self.calls = []
        self.direct = 0
        self.browser = browser
        context = browser.context
        context.route(BASE + "**", local_asset)
        context.expose_function("issue", self.issue)
        context.expose_function("finish", self.finish)
        context.expose_function("countDirect", self.count_direct)
        context.add_init_script(TRANSPORT)

    def count_direct(self):
        self.direct += 1

    def issue(self, address):
        endpoint = permit(address)
        self.calls.append(dict(status=0, source=None, error="unfinished", subrequests=0))
        return dict(slot=len(self.calls)-1, endpoint=endpoint)

    def finish(self, slot, status, source, error, subrequests, mime=None):
        self.calls[slot] = dict(status=status, source=source, error=error, subrequests=subrequests, mime=mime)

    def run(self, url, folder):
        self.calls = []
        self.direct = 0
        result = dict(started=now())
        start = time.monotonic()
        output = folder / "paste.epub"
        try:
            self.browser.download(url, "default", output)
            with ZipFile(output) as book:
                if any(b'workers.dev/?' in book.read(f) for f in book.namelist() if f.endswith(('.xhtml','.opf'))):
                    raise ValueError("Unexpected endpoint in EPUB")
            result["bytes"] = output.stat().st_size
        except Exception as error:
            output.unlink(missing_ok=True)
            result["error"] = "Page needs capture" if "marked pages" in str(error) else type(error).__name__
        result.update(seconds=round(time.monotonic()-start,2), finished=now(), direct=self.direct, calls=self.calls)
        return result


def run(rows):
    for key in ("DISPLAY","WAYLAND_DISPLAY","OPENROUTER_API_KEY","DALA_PAID_LEDGER"):
        os.environ.pop(key, None)
    os.environ['BROWSER'] = '/bin/false'
    OUT.mkdir(exist_ok=True)
    file_master.CONVERSION_TIMEOUT_SECONDS = 180
    ref = git("rev-parse","master^{commit}")
    with tempfile.TemporaryDirectory(dir=SCRATCH) as tmp:
        work = Path(tmp)
        os.environ["DALA_DEBUG_DIR"] = str(work/"debug")
        with server(work,ref) as checkout, ThreadPoolExecutor(1) as pool, Browser('paste',work/'paste-profile') as client:
            master = Runner('master',work,checkout)
            trial = Trial(client)
            try:
                for n in rows:
                    if shutil.disk_usage(ROOT).free < 2**31 or shutil.disk_usage(work).free < 600e6:
                        raise RuntimeError("Disk limit")
                    url = URLS[n][1]
                    folder = OUT / f'{n:02}'
                    folder.mkdir(exist_ok=True)
                    print(now(), n, 'start',flush=True)
                    job = pool.submit(master.run,url,'default',folder,0)
                    relay = trial.run(url,folder)
                    old = job.result()
                    data = dict(url=url,master=ref,branch=git('rev-parse','HEAD'),paths=dict(master=old,paste=relay))
                    (folder/'run.json').write_text(json.dumps(data,indent=2)+'\n')
                    print(n,relay.get('bytes',relay.get('error')),len(relay['calls']),relay['seconds'],
                          [c['error'] for c in relay['calls'] if c['error']][:3],flush=True)
            finally:
                pool.submit(master.stack.close).result()


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--rows',type=int,nargs='+',choices=CORE)
    run(parser.parse_args().rows or CORE)
