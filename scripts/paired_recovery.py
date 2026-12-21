"""Check the original readable misses against each new finished EPUB offline."""

from collections import Counter
import json
from pathlib import Path

if __package__:
    from .file_images import images
else:
    from file_images import images

OUT = Path(__file__).resolve().parents[1] / "parity-out"


def recovery(folder: Path):
    totals = Counter()
    for record in sorted((folder / "bookmarklet").glob("*/run.json")):
        data = json.loads(record.read_text())
        missing = data.get("stats", {}).get("images", {}).get("missing_paths", [])
        readable = [item["path"] for item in data["images"] if item.get("readable") and item["path"] in missing]
        if not readable:
            continue
        case = record.parent.name
        totals["original"] += len(readable)
        print(case, len(readable), "original readable misses")
        for name in ("bookmarklet", "extension"):
            candidate = folder / "paired" / case / f"{name}.epub"
            if not candidate.exists():
                print(name, "no book")
                continue
            _, stats = images(record.with_name("master.epub"), candidate)
            remaining = [path for path in readable if path in stats["missing_paths"]]
            recovered = len(readable) - len(remaining)
            totals[name] += recovered
            print(name, recovered, "recovered. Still unmatched:", *remaining)
    return dict(totals)


if __name__ == "__main__":
    print(recovery(OUT))
