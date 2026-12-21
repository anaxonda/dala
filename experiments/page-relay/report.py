"""Read the two downloaded books, write a local HTML review and a Markdown table."""
from collections import Counter
from hashlib import sha256
from html import escape
import json
import math
from pathlib import Path
from statistics import median
import sys
from urllib.parse import urlsplit
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from file_diff import compare, read_book, WORDS
from file_images import _assets
from file_report import describe, page, verdict
from bookmarklet_live import CORE
from paired_report import mislabeled_html


def inspect(folder):
    data = json.loads((folder / 'run.json').read_text())
    old, new = (data['paths'][name] for name in ('master', 'paste'))
    links = ['<a href="../index.html">All pairs</a>', '<a href="run.json">Timings</a>']
    for name, item in [('master',old),('paste',new)]:
        if 'error' in item:
            links.append(escape(item['error']))
        else:
            path = folder / f'{name}.epub'
            with ZipFile(path) as z:
                assert z.testzip() is None
            item.update(describe(path))
            links.append(f'<a href="{name}.epub">{name.title()} EPUB</a>')
    diff = folder / 'diff.html'
    stats = {}
    if 'error' not in old and 'error' not in new:
        stats = compare(folder/'master.epub',folder/'paste.epub',diff)
    result, why = verdict(stats,old,new)
    if stats:
        mislabeled = sum(mislabeled_html(folder/'master.epub', [name])
                         for name in stats['images']['missing_paths'])
        if mislabeled:
            why += f' ({mislabeled} HTML files labeled SVG in master)'
    directions = '<p>'+' · '.join(links)+'</p><p>'+escape(result.title()+' · '+why)+'</p>'
    if stats:
        diff.write_text(diff.read_text().replace('<header>','<header>'+directions,1))
    else:
        diff.write_text(page('Missing pair',directions))
        if 'error' not in old:
            path=folder/'master.epub'
            book=read_book(path)
            stats.update(left_words=sum(len(WORDS.findall(line)) for c in book.chapters for line in c.lines),
                         left_images=len(_assets(path)))
    summary = dict(stats=stats, verdict=result, reason=why, **data)
    return summary


def report(root):
    index, lines = [], []
    sums, results, errors = Counter(), Counter(), Counter()
    calls, scores, times, fetches = [], [], [], []
    for number in CORE:
        folder = root / f'{number:02}'
        if not (folder/'run.json').exists():
            continue
        cache = folder/'summary.json'
        signature = sha256(Path(__file__).read_bytes())
        signature.update((folder/'run.json').read_bytes())
        for f in sorted(folder.glob('*.epub')):
            signature.update(f.read_bytes())
        row = json.loads(cache.read_text()) if cache.exists() else {}
        if row.get('signature')!=signature.hexdigest() or not (folder/'diff.html').exists():
            row=inspect(folder)
            row['signature']=signature.hexdigest()
            cache.write_text(json.dumps(row,indent=2)+'\n')
        old, new = row['paths']['master'],row['paths']['paste']
        stats = row['stats']
        results[row['verdict']]+=1
        sums['master']+='bytes' in old
        sums['paste']+='bytes' in new
        sums['matched']+=stats.get('images',{}).get('matched',0)
        sums['kept']+=round(stats.get('coverage',0)*stats.get('left_words',0))
        for k in ('left_words','left_images','right_words','right_images'):
            sums[k]+=stats.get(k,0)
        if 'coverage' in stats:
            scores.append(stats['coverage'])
        n = len(new['calls'])
        via = Counter(x.get('source') or 'failed' for x in new['calls'])
        sums.update(via)
        errors.update(x['error'] for x in new['calls'] if x.get('error'))
        reqs=[x['subrequests'] for x in new['calls']]
        fetches.extend(reqs)
        calls.append(n)
        sums['direct']+=new['direct']
        times.append(new['seconds'])
        label=f'{number:02} {urlsplit(row["url"]).hostname.removeprefix("www.")}'
        url=f'{number:02}/diff.html'
        words=f"{stats['coverage']:.1%}" if 'coverage' in stats else '—'
        pics=f"{stats.get('images',{}).get('matched',0)}/{stats.get('left_images','—')}"
        sources=', '.join(str(count)+' '+kind.replace(';',' ') for kind,count in via.items()) or '—'
        reason=row['verdict'].title()+' · '+row['reason']
        cells=[words,pics,str(stats.get('right_images','—')),f"{new['seconds']:.2f}",str(n),
               str(sum(reqs)),str(new['direct']),sources,reason]
        lines.append('| ['+label+'](../parity-out/page-relay/'+url+') | '+' | '.join(cells)+' |')
        index.append(f'<tr><td><a href="{url}">{escape(label)}</a></td>'+''.join('<td>'+escape(x)+'</td>' for x in cells)+'</tr>')
    columns=['Finished files','Words','Matched / master','Paste pics','Seconds','Calls','Fetches','Direct','Source','Automatic verdict']
    table='<table><tr>'+''.join('<th>'+x+'</th>' for x in columns)+'</tr>'+''.join(index)+'</table>'
    (root/'index.html').write_text(page('Master popup and relayed paste',table))
    (root/'table.md').write_text('| '+' | '.join(columns)+' |\n|'+' --- |'*len(columns)+'\n'+'\n'.join(lines)+'\n')
    print(len(lines),results, sums,errors)
    if scores:
        print('median word retention', median(scores),'weighted',sums['kept']/sums['left_words'])
    for label,values in [('latency',times),('calls',calls),('subrequests',fetches)]:
        if values:
            print(label,'total',round(sum(values),2),'median',median(values),'p95',sorted(values)[math.ceil(len(values)*.95)-1],'max',max(values))


if __name__=='__main__':
    report(Path(sys.argv[1]))
