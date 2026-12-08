#!/usr/bin/env python3
"""Generate timestamped HTML documents for the dashboard's Pagefind index."""

from __future__ import annotations

import argparse
from collections import Counter
import html
import json
import re
import sys
import unicodedata
from pathlib import Path

_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]+$")
_WORD = re.compile(r"[a-z0-9]+")
_TIMESTAMP_LINE = re.compile(r"^\s*\[(\d{1,2}(?::\d{2}){1,2})\]\s*(.*)$")
_FRONTMATTER_FIELD = re.compile(r"^([A-Za-z0-9_-]+):\s*(.*?)\s*$")
_MARKDOWN_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")


def _frontmatter(markdown: str) -> tuple[dict[str, str], str]:
    lines = markdown.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, markdown
    for end, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            fields = {}
            for entry in lines[1:end]:
                match = _FRONTMATTER_FIELD.match(entry)
                if match:
                    value = match.group(2).strip()
                    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
                        value = value[1:-1]
                    fields[match.group(1)] = value
            return fields, "\n".join(lines[end + 1 :])
    return {}, markdown


def _timestamp_seconds(timestamp: str) -> int:
    parts = [int(part) for part in timestamp.split(":")]
    if len(parts) == 2:
        minutes, seconds = parts
        return minutes * 60 + seconds
    hours, minutes, seconds = parts
    return hours * 3600 + minutes * 60 + seconds


def _plain_text(markdown: str) -> str:
    text = _MARKDOWN_LINK.sub(r"\1", markdown)
    text = re.sub(r"[*_`~]{1,3}", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _search_words(text: str) -> list[str]:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    return _WORD.findall(normalized)


def parse_transcript(markdown: str) -> tuple[str, list[dict[str, str | int]]]:
    """Return the channel and timestamped transcript segments."""
    metadata, body = _frontmatter(markdown)
    segments: list[dict[str, str | int]] = []
    current: dict[str, str | int] | None = None

    for line in body.splitlines():
        match = _TIMESTAMP_LINE.match(line)
        if match:
            text = _plain_text(match.group(2))
            seconds = _timestamp_seconds(match.group(1))
            if segments and segments[-1]["seconds"] == seconds:
                current = segments[-1]
                if text:
                    current["text"] = f'{current["text"]} {text}'.strip()
            else:
                current = {"seconds": seconds, "timestamp": match.group(1), "text": text}
                segments.append(current)
        elif current is not None and line.strip():
            text = _plain_text(line)
            if text:
                current["text"] = f'{current["text"]} {text}'.strip()

    segments = [segment for segment in segments if segment["text"]]
    if not segments:
        text = _plain_text(body)
        if text:
            segments = [{"seconds": 0, "timestamp": "00:00", "text": text}]
    return metadata.get("channel", "").strip().strip("'\""), segments


def _transcript_path(source_root: Path, raw_path: str) -> Path:
    transcript_root = (source_root / "sources" / "youtube" / "videos" / "transcripts").resolve()
    path = (source_root / raw_path).resolve()
    try:
        path.relative_to(transcript_root)
    except ValueError as exc:
        raise ValueError(f"transcript path is outside the transcript directory: {raw_path}") from exc
    return path


def _page_html(
    video_id: str,
    title: str,
    channel: str,
    segments: list[dict[str, str | int]],
) -> str:
    escaped_id = html.escape(video_id, quote=True)
    escaped_title = html.escape(title, quote=True)
    escaped_channel = html.escape(channel, quote=True)
    sections = []
    for segment in segments:
        seconds = int(segment["seconds"])
        timestamp = html.escape(str(segment["timestamp"]))
        text = html.escape(str(segment["text"]))
        sections.append(
            f'<section><h2 id="at-{seconds}">[{timestamp}]</h2><p>{text}</p></section>'
        )
    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "<head>\n"
        '<meta charset="utf-8">\n'
        f"<title>{escaped_title}</title>\n"
        f'<meta data-pagefind-meta="video_id[content]" content="{escaped_id}">\n'
        f'<meta data-pagefind-meta="channel[content]" content="{escaped_channel}">\n'
        "</head>\n"
        "<body>\n"
        '<main data-pagefind-body>\n'
        f"<h1>{escaped_title}</h1>\n"
        f"<p>{escaped_channel}</p>\n"
        f'{"".join(sections)}\n'
        "</main>\n"
        "</body>\n"
        "</html>\n"
    )


def build_transcript_pages(source_root: Path, output_dir: Path) -> dict[str, int]:
    """Write one Pagefind document per catalog video with an available transcript."""
    catalog_path = source_root / "sources" / "youtube" / "video-id.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    if not isinstance(catalog, list):
        raise ValueError(f"expected a list in {catalog_path}")

    output_dir.mkdir(parents=True, exist_ok=True)
    seen: set[str] = set()
    generated = 0
    missing = 0
    regex_segments: list[dict[str, str | int]] = []
    vocabulary: Counter[str] = Counter()
    for item in catalog:
        if not isinstance(item, dict) or not item.get("transcript"):
            continue
        video_id = str(item.get("video_id") or "").strip()
        if not _VIDEO_ID.fullmatch(video_id):
            print(f"Skipping transcript with invalid video id: {video_id!r}", file=sys.stderr)
            continue
        if video_id in seen:
            continue
        seen.add(video_id)

        transcript_path = _transcript_path(source_root, str(item["transcript"]))
        if not transcript_path.is_file():
            missing += 1
            continue
        channel, segments = parse_transcript(transcript_path.read_text(encoding="utf-8"))
        if not segments:
            print(f"Skipping empty transcript for {video_id}", file=sys.stderr)
            continue

        title = str(item.get("title") or video_id).strip()
        page = _page_html(video_id, title, channel, segments)
        (output_dir / f"{video_id}.html").write_text(page, encoding="utf-8")
        vocabulary.update(_search_words(title))
        vocabulary.update(_search_words(channel))
        for segment in segments:
            vocabulary.update(_search_words(str(segment["text"])))
            regex_segments.append(
                {
                    "video_id": video_id,
                    "title": title,
                    "channel": channel,
                    "seconds": int(segment["seconds"]),
                    "text": str(segment["text"]),
                }
            )
        generated += 1

    (output_dir / "regex-index.json").write_text(
        json.dumps({"segments": regex_segments}, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    (output_dir / "search-vocabulary.json").write_text(
        json.dumps(
            {"terms": [{"term": term, "count": count} for term, count in sorted(vocabulary.items())]},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )
    return {"generated": generated, "missing": missing}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", default="source", help="Checkout of the Book of AI source repository")
    parser.add_argument(
        "--output-dir",
        default="_site/transcript-search",
        help="Directory for generated transcript HTML pages",
    )
    args = parser.parse_args(argv)
    result = build_transcript_pages(Path(args.source_dir), Path(args.output_dir))
    print(
        f"Generated {result['generated']} transcript pages; "
        f"{result['missing']} catalog transcript files were missing."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
