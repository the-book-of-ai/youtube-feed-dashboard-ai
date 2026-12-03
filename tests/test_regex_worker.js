const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "assets", "js", "regex-search-worker.js"),
  "utf8"
);
const segments = [
  {
    video_id: "video1",
    title: "Transcript one",
    channel: "Example",
    seconds: 42,
    text: "PHP regex can find a memory wall.",
  },
  {
    video_id: "video2",
    title: "Transcript two",
    channel: "Example",
    seconds: 88,
    text: "This passage has no match.",
  },
];

async function search(query, searchSegments = segments) {
  const messages = [];
  const context = {
    self: { postMessage: (message) => messages.push(message) },
    fetch: async () => ({ ok: true, json: async () => ({ segments: searchSegments }) }),
  };
  vm.runInNewContext(source, context);
  await context.self.onmessage({ data: { query, indexUrl: "/regex-index.json" } });
  return messages[messages.length - 1];
}

test("supports slash-delimited regex patterns and flags", async () => {
  const result = await search("/memory\\s+wall/i");
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].videoId, "video1");
  assert.equal(result.results[0].seconds, 42);
  assert.equal(
    result.results[0].text.slice(result.results[0].matchStart, result.results[0].matchEnd),
    "memory wall"
  );
});

test("reports invalid expressions and unsupported flags", async () => {
  const invalid = await search("/(/");
  assert.equal(invalid.invalidPattern, true);
  assert.match(invalid.error, /regular expression/i);
  const unsupported = await search("/php/z");
  assert.equal(unsupported.invalidPattern, true);
  assert.match(unsupported.error, /unsupported/i);
});

test("caps excessively long expressions", async () => {
  const result = await search("a".repeat(201));
  assert.match(result.error, /200 characters or fewer/);
});

test("returns no more than 50 matching passages", async () => {
  const manySegments = Array.from({ length: 60 }, (_, seconds) => ({
    video_id: "video" + seconds,
    title: "Transcript",
    channel: "Example",
    seconds,
    text: "matches",
  }));
  const result = await search("matches", manySegments);
  assert.equal(result.results.length, 50);
  assert.equal(result.truncated, true);
});

test("does not mark exactly 50 results as truncated", async () => {
  const fiftySegments = Array.from({ length: 50 }, (_, seconds) => ({
    video_id: "video" + seconds,
    title: "Transcript",
    channel: "Example",
    seconds,
    text: "matches",
  }));
  const result = await search("matches", fiftySegments);
  assert.equal(result.results.length, 50);
  assert.equal(result.truncated, false);
});
