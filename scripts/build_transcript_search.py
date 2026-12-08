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
_STOPWORDS = frozenset({
    "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
    "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
    "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
    "don", "down", "during", "each", "few", "for", "from", "further", "get", "got",
    "had", "has", "have", "having", "he", "her", "here", "hers", "herself", "him",
    "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its", "itself",
    "just", "know", "like", "ll", "make", "me", "more", "most", "my", "myself",
    "no", "nor", "not", "now", "of", "off", "on", "once", "one", "only", "or",
    "other", "our", "ours", "ourselves", "out", "over", "own", "re", "really",
    "right", "s", "same", "say", "see", "she", "should", "so", "some", "such",
    "t", "take", "than", "that", "the", "their", "theirs", "them", "themselves",
    "then", "there", "these", "they", "thing", "think", "this", "those", "through",
    "to", "too", "under", "until", "up", "use", "ve", "very", "want", "was",
    "way", "we", "well", "were", "what", "when", "where", "which", "while", "who",
    "whom", "why", "will", "with", "would", "you", "your", "yours", "yourself",
    "yourselves",
})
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
    return [word for word in _WORD.findall(normalized) if len(word) >= 3 and word not in _STOPWORDS]


def _load_video_themes(search_index_path: Path | None) -> dict[str, list[str]]:
    if search_index_path is None or not search_index_path.is_file():
        return {}
    try:
        payload = json.loads(search_index_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    themes_by_id: dict[str, list[str]] = {}
    for video in payload.get("videos", []) if isinstance(payload, dict) else []:
        if not isinstance(video, dict):
            continue
        video_id = str(video.get("id") or "").strip()
        themes = [str(theme).strip() for theme in video.get("themes", []) if str(theme).strip()]
        if video_id and themes:
            themes_by_id[video_id] = themes
    return themes_by_id


def _serialize_vocabulary(counter: Counter[str], min_count: int) -> list[dict[str, str | int]]:
    return [
        {"term": term, "count": count}
        for term, count in sorted(counter.items())
        if count >= min_count
    ]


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
    themes: list[str] | None = None,
) -> str:
    escaped_id = html.escape(video_id, quote=True)
    escaped_title = html.escape(title, quote=True)
    escaped_channel = html.escape(channel, quote=True)
    theme_metas = "".join(
        f'<meta data-pagefind-filter="theme[content]" content="{html.escape(theme, quote=True)}">\n'
        for theme in (themes or [])
    )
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
        f"{theme_metas}"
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


def build_transcript_pages(
    source_root: Path,
    output_dir: Path,
    search_index_path: Path | None = None,
) -> dict[str, int]:
    """Write one Pagefind document per catalog video with an available transcript."""
    catalog_path = source_root / "sources" / "youtube" / "video-id.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    if not isinstance(catalog, list):
        raise ValueError(f"expected a list in {catalog_path}")

    themes_by_id = _load_video_themes(search_index_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    seen: set[str] = set()
    generated = 0
    missing = 0
    regex_segments: list[dict[str, str | int]] = []
    vocabulary: Counter[str] = Counter()
    theme_vocabularies: dict[str, Counter[str]] = {}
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
        video_themes = themes_by_id.get(video_id, [])
        page = _page_html(video_id, title, channel, segments, video_themes)
        (output_dir / f"{video_id}.html").write_text(page, encoding="utf-8")

        video_words = _search_words(title) + _search_words(channel)
        for segment in segments:
            seg_text = str(segment["text"])
            video_words.extend(_search_words(seg_text))
            regex_segments.append(
                {
                    "video_id": video_id,
                    "title": title,
                    "channel": channel,
                    "seconds": int(segment["seconds"]),
                    "text": seg_text,
                }
            )
        vocabulary.update(video_words)
        for theme in video_themes:
            theme_vocabularies.setdefault(theme, Counter()).update(video_words)
        generated += 1

    min_count = 2 if generated >= 5 else 1
    vocab_payload: dict[str, object] = {
        "terms": _serialize_vocabulary(vocabulary, min_count),
    }
    if theme_vocabularies:
        vocab_payload["themes"] = {
            theme: _serialize_vocabulary(counter, min_count if sum(counter.values()) >= 50 else 1)
            for theme, counter in sorted(theme_vocabularies.items())
        }

    (output_dir / "regex-index.json").write_text(
        json.dumps({"segments": regex_segments}, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    (output_dir / "search-vocabulary.json").write_text(
        json.dumps(vocab_payload, ensure_ascii=False, separators=(",", ":")) + "\n",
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
    parser.add_argument(
        "--search-index",
        default="assets/data/search-index.json",
        help="Optional search-index.json used to tag transcripts by theme",
    )
    args = parser.parse_args(argv)
    result = build_transcript_pages(
        Path(args.source_dir),
        Path(args.output_dir),
        Path(args.search_index) if args.search_index else None,
    )
    print(
        f"Generated {result['generated']} transcript pages; "
        f"{result['missing']} catalog transcript files were missing."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
