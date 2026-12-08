const assert = require("node:assert/strict");
const test = require("node:test");
const { suggest } = require("../assets/js/search-suggestions.js");

const vocabulary = [
  { term: "memory", count: 8 },
  { term: "retrieval", count: 3 },
  { term: "agent", count: 7 },
  { term: "gpt", count: 5 },
  { term: "llm", count: 6 },
  { term: "wish", count: 20 },
];

test("suggests a correction for a misspelled word", () => {
  assert.equal(suggest("memroy", vocabulary), "memory");
});

test("corrects multiple words and preserves correctly spelled terms", () => {
  assert.equal(suggest("retrievel agent", vocabulary), "retrieval agent");
});

test("handles transposed characters", () => {
  assert.equal(suggest("agnet", vocabulary), "agent");
});

test("suggests single-edit corrections for 3-character technical terms", () => {
  assert.equal(suggest("gtp", vocabulary), "gpt");
  assert.equal(suggest("lmm", vocabulary), "llm");
});

test("preserves stopwords instead of correcting them to unrelated words", () => {
  assert.equal(suggest("with memroy", vocabulary), "with memory");
  assert.equal(suggest("with", vocabulary), "");
});

test("does not suggest when the query already matches", () => {
  assert.equal(suggest("memory", vocabulary), "");
});

test("does not suggest for short or distant words", () => {
  assert.equal(suggest("ai", vocabulary), "");
  assert.equal(suggest("unrelated", vocabulary), "");
});
