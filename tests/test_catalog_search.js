const assert = require("node:assert/strict");
const test = require("node:test");
const { search } = require("../assets/js/catalog-search.js");

const videos = [
  {
    id: "v1",
    title: "Said to be available soon",
    channel: "Daily News",
    description: "General storage update",
    date: "2026-12-03",
  },
  {
    id: "v2",
    title: "Building AI Agents",
    channel: "AI Engineer",
    description: "Hands-on walkthrough",
    date: "2026-12-01",
  },
  {
    id: "v3",
    title: "Systems overview",
    channel: "Tech Talk",
    description: "Covers agentic workflows and AI tools",
    date: "2026-12-02",
  },
  {
    id: "v4",
    title: "Agentic Coding Guide",
    channel: "Dev Channel",
    description: "",
    date: "2026-12-03",
  },
];

test("avoids substring false positives for short tokens like ai and rag", () => {
  const aiResults = search(videos, "ai");
  assert.deepEqual(
    aiResults.map((video) => video.id),
    ["v2", "v3"]
  );

  const ragResults = search(videos, "rag");
  assert.deepEqual(ragResults, []);
});

test("supports prefix matching for tokens of length 3 or more", () => {
  const results = search(videos, "agent");
  assert.deepEqual(
    results.map((video) => video.id),
    ["v4", "v2", "v3"]
  );
});

test("ranks exact title phrase and title matches above description matches", () => {
  const results = search(
    [
      {
        id: "desc",
        title: "Weekly roundup",
        channel: "Channel A",
        description: "Deep dive on memory wall",
        date: "2026-12-05",
      },
      {
        id: "split",
        title: "Memory tuning across the wall",
        channel: "Channel B",
        description: "",
        date: "2026-12-04",
      },
      {
        id: "phrase",
        title: "Hitting the Memory Wall",
        channel: "Channel C",
        description: "",
        date: "2026-12-01",
      },
    ],
    "memory wall"
  );
  assert.deepEqual(
    results.map((video) => video.id),
    ["phrase", "split", "desc"]
  );
});

test("normalizes diacritics and punctuation consistently", () => {
  const results = search(
    [{ id: "c1", title: "Café GPT-4o benchmarks", channel: "AI", description: "", date: "2026-12-01" }],
    "cafe gpt 4o"
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].id, "c1");
});
