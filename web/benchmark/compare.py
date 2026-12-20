"""Compare article body extraction on pinned Zyte HTML snapshots."""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re
import statistics
import subprocess
from urllib.parse import urlsplit

import trafilatura


def shingles(text):
    tokens = re.findall(r"\w+", text.casefold())
    return Counter(tuple(tokens[i : i + 4]) for i in range(max(1, len(tokens) - 3)))


def compare(gold, prediction):
    predicted = shingles(prediction)
    overlap = sum((gold & predicted).values())
    predicted_count = sum(predicted.values())
    precision = overlap / predicted_count if predicted_count else 0
    recall = overlap / sum(gold.values())
    f1 = 2 * precision * recall / (precision + recall) if overlap else 0
    return {"precision": precision, "recall": recall, "f1": f1, "empty": not prediction}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path, help="checkout of article-extraction-benchmark")
    parser.add_argument("--details", type=Path, help="write per-page metrics to this JSON file")
    args = parser.parse_args()
    corpus = args.corpus.resolve()
    labels = json.loads((corpus / "ground-truth.json").read_text(encoding="utf-8"))
    ids = sorted(labels)
    sample_size = 80
    if len(ids) < sample_size:
        parser.error(f"index contains {len(ids)} pages, expected at least {sample_size}")
    sample = [ids[i * len(ids) // sample_size] for i in range(sample_size)]

    pages = []
    for item_id in sample:
        url = labels[item_id]["url"]
        with gzip.open(corpus / "html" / f"{item_id}.html.gz", "rt", encoding="utf-8") as source:
            extracted = trafilatura.extract(
                source.read(), include_images=True, include_tables=True, output_format="html"
            )
        pages.append({"id": item_id, "url": url, "trafilatura": extracted})

    baseline = Path(__file__).with_name("extract.mjs")
    completed = subprocess.run(
        ["node", "--experimental-strip-types", str(baseline), str(corpus)],
        input=json.dumps(pages),
        text=True,
        stdout=subprocess.PIPE,
        check=True,
    )
    outputs = json.loads(completed.stdout)
    metrics = []
    for item_id in sample:
        output = outputs[item_id]
        label = labels[item_id]
        gold = shingles(label["articleBody"])
        metrics.append(
            {
                "id": item_id,
                "url": label["url"],
                "scores": {name: compare(gold, body) for name, body in output["body"].items()},
                "errors": output["errors"],
            }
        )

    hosts = {urlsplit(item["url"]).hostname.removeprefix("www.") for item in pages}
    print(f"{sample_size} pages, {len(hosts)} hostnames | Trafilatura {trafilatura.__version__}")
    print(
        f"{'Extractor':<14} {'Precision':>9} {'Recall':>9} {'F1':>9} "
        f"{'Empty':>7} {'F1 < .50':>9} {'Errors':>7}"
    )
    for extractor in ("trafilatura", "readability", "dala"):
        scores = [item["scores"][extractor] for item in metrics]
        precision = statistics.mean(score["precision"] for score in scores)
        recall = statistics.mean(score["recall"] for score in scores)
        f1 = statistics.mean(score["f1"] for score in scores)
        empty = sum(score["empty"] for score in scores)
        weak = sum(score["f1"] < 0.50 for score in scores)
        errors = sum(extractor in item["errors"] for item in metrics)
        print(
            f"{extractor:<14} {precision:>9.3f} {recall:>9.3f} {f1:>9.3f} "
            f"{empty:>7} {weak:>9} {errors:>7}"
        )

    for baseline_name in ("trafilatura", "readability"):
        delta = [
            item["scores"]["dala"]["f1"] - item["scores"][baseline_name]["f1"]
            for item in metrics
        ]
        wins = sum(value > 0.000001 for value in delta)
        losses = sum(value < -0.000001 for value in delta)
        ties = len(delta) - wins - losses
        print(f"Dala vs. {baseline_name} page wins/ties/losses: {wins}/{ties}/{losses}")

    if args.details:
        args.details.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
