import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_transcript_search


class TranscriptSearchTests(unittest.TestCase):
    def test_parse_transcript_keeps_timestamps_and_merges_continuation_lines(self):
        channel, segments = build_transcript_search.parse_transcript(
            """---
title: "Example"
channel: "A & B"
---

[00:12] **First** sentence.
continued line.

[01:02:03] Second sentence.
"""
        )

        self.assertEqual(channel, "A & B")
        self.assertEqual(
            segments,
            [
                {"seconds": 12, "timestamp": "00:12", "text": "First sentence. continued line."},
                {"seconds": 3723, "timestamp": "01:02:03", "text": "Second sentence."},
            ],
        )

    def test_builds_safe_pagefind_pages_and_skips_missing_transcripts(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            transcripts = root / "sources" / "youtube" / "videos" / "transcripts"
            transcripts.mkdir(parents=True)
            (root / "sources" / "youtube" / "video-id.json").write_text(
                json.dumps(
                    [
                        {
                            "video_id": "video_1",
                            "title": 'A "quoted" title',
                            "transcript": "sources/youtube/videos/transcripts/transcript_video_1.md",
                        },
                        {
                            "video_id": "video_2",
                            "title": "Missing",
                            "transcript": "sources/youtube/videos/transcripts/transcript_video_2.md",
                        },
                        {"video_id": "video_3", "transcript": None},
                    ]
                ),
                encoding="utf-8",
            )
            (transcripts / "transcript_video_1.md").write_text(
                '---\nchannel: "Example Channel"\n---\n[00:45] Text with <markup>.\n',
                encoding="utf-8",
            )
            output = root / "site" / "transcript-search"

            result = build_transcript_search.build_transcript_pages(root, output)

            page = (output / "video_1.html").read_text(encoding="utf-8")
            regex_index = json.loads((output / "regex-index.json").read_text(encoding="utf-8"))
            vocabulary = json.loads((output / "search-vocabulary.json").read_text(encoding="utf-8"))
            self.assertEqual(result, {"generated": 1, "missing": 1})
            self.assertIn('video_id[content]" content="video_1"', page)
            self.assertIn("A &quot;quoted&quot; title", page)
            self.assertIn('id="at-45"', page)
            self.assertIn("Text with &lt;markup&gt;.", page)
            self.assertEqual(
                regex_index["segments"],
                [
                    {
                        "video_id": "video_1",
                        "title": 'A "quoted" title',
                        "channel": "Example Channel",
                        "seconds": 45,
                        "text": "Text with <markup>.",
                    }
                ],
            )
            terms = {entry["term"]: entry["count"] for entry in vocabulary["terms"]}
            self.assertEqual(terms["text"], 1)
            self.assertEqual(terms["quoted"], 1)
            self.assertNotIn("with", terms)
            self.assertFalse((output / "video_2.html").exists())

    def test_filters_stopwords_prunes_singletons_and_writes_theme_vocabularies(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            transcripts = root / "sources" / "youtube" / "videos" / "transcripts"
            transcripts.mkdir(parents=True)
            catalog = []
            for idx in range(5):
                video_id = f"video_{idx}"
                rel = f"sources/youtube/videos/transcripts/{video_id}.md"
                catalog.append(
                    {"video_id": video_id, "title": f"Agents Episode {idx}", "transcript": rel}
                )
                extra = "singletonword" if idx == 0 else ""
                (transcripts / f"{video_id}.md").write_text(
                    f'---\nchannel: "AI Channel"\n---\n[00:10] Memory and retrieval with {extra}.\n',
                    encoding="utf-8",
                )
            (root / "sources" / "youtube" / "video-id.json").write_text(
                json.dumps(catalog), encoding="utf-8"
            )
            search_index_path = root / "search-index.json"
            search_index_path.write_text(
                json.dumps({"videos": [{"id": "video_0", "themes": ["Agents"]}]}),
                encoding="utf-8",
            )
            output = root / "site" / "transcript-search"

            build_transcript_search.build_transcript_pages(root, output, search_index_path)

            page0 = (output / "video_0.html").read_text(encoding="utf-8")
            self.assertIn('data-pagefind-filter="theme[content]" content="Agents"', page0)
            vocabulary = json.loads((output / "search-vocabulary.json").read_text(encoding="utf-8"))
            terms = {entry["term"]: entry["count"] for entry in vocabulary["terms"]}
            self.assertEqual(terms["memory"], 5)
            self.assertNotIn("with", terms)
            self.assertNotIn("and", terms)
            self.assertNotIn("singletonword", terms)
            self.assertIn("Agents", vocabulary["themes"])
            agent_terms = {entry["term"] for entry in vocabulary["themes"]["Agents"]}
            self.assertIn("memory", agent_terms)

    def test_rejects_transcript_paths_outside_source_transcript_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "outside the transcript directory"):
                build_transcript_search._transcript_path(Path(tmp), "../private.md")


if __name__ == "__main__":
    unittest.main()
