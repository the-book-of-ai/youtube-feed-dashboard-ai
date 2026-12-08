const assert = require("node:assert/strict");
const test = require("node:test");
const { suggest } = require("../assets/js/search-suggestions.js");

const vocabulary = [
  { term: "memory", count: 8 },
  { term: "retrieval", count: 3 },
  { term: "agent", count: 7 },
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

test("does not suggest when the query already matches", () => {
  assert.equal(suggest("memory", vocabulary), "");
});

test("does not suggest for short or distant words", () => {
  assert.equal(suggest("ai", vocabulary), "");
  assert.equal(suggest("unrelated", vocabulary), "");
});
