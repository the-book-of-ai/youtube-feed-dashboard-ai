(function () {
  "use strict";

  var STOPWORDS = Object.create(null);
  [
    "about", "above", "after", "again", "against", "all", "and", "any", "are",
    "because", "been", "before", "being", "below", "between", "both", "but",
    "can", "could", "did", "does", "doing", "don", "down", "during", "each",
    "few", "for", "from", "further", "get", "got", "had", "has", "have",
    "having", "her", "here", "hers", "herself", "him", "himself", "his", "how",
    "into", "its", "itself", "just", "know", "like", "make", "more", "most",
    "myself", "nor", "not", "now", "off", "once", "one", "only", "other",
    "our", "ours", "ourselves", "out", "over", "own", "really", "right",
    "same", "say", "see", "she", "should", "some", "such", "take", "than",
    "that", "the", "their", "theirs", "them", "themselves", "then", "there",
    "these", "they", "thing", "think", "this", "those", "through", "too",
    "under", "until", "use", "very", "want", "was", "way", "well", "were",
    "what", "when", "where", "which", "while", "who", "whom", "why", "will",
    "with", "would", "you", "your", "yours", "yourself", "yourselves"
  ].forEach(function (word) {
    STOPWORDS[word] = true;
  });

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function editDistance(left, right, limit) {
    if (Math.abs(left.length - right.length) > limit) return limit + 1;
    var previousPrevious = null;
    var previous = [];
    for (var j = 0; j <= right.length; j++) previous[j] = j;

    for (var i = 1; i <= left.length; i++) {
      var current = [i];
      var rowMinimum = i;
      for (j = 1; j <= right.length; j++) {
        var cost = left.charAt(i - 1) === right.charAt(j - 1) ? 0 : 1;
        current[j] = Math.min(
          previous[j] + 1,
          current[j - 1] + 1,
          previous[j - 1] + cost
        );
        if (
          previousPrevious &&
          i > 1 &&
          j > 1 &&
          left.charAt(i - 1) === right.charAt(j - 2) &&
          left.charAt(i - 2) === right.charAt(j - 1)
        ) {
          current[j] = Math.min(current[j], previousPrevious[j - 2] + 1);
        }
        if (current[j] < rowMinimum) rowMinimum = current[j];
      }
      if (rowMinimum > limit) return limit + 1;
      previousPrevious = previous;
      previous = current;
    }
    return previous[right.length];
  }

  function suggest(query, vocabulary) {
    var words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return "";

    var candidates = Object.create(null);
    (vocabulary || []).forEach(function (entry) {
      var term = normalize(typeof entry === "string" ? entry : entry.term);
      if (!term || term.indexOf(" ") !== -1 || term.length < 3 || STOPWORDS[term]) return;
      var count = typeof entry === "string" ? 1 : Number(entry.count) || 1;
      if (!candidates[term] || candidates[term] < count) candidates[term] = count;
    });

    var changed = false;
    var corrected = words.map(function (word) {
      if (candidates[word] || STOPWORDS[word] || word.length < 3) return word;
      var maxDistance = word.length > 6 ? 2 : 1;
      var bestTerm = "";
      var bestDistance = maxDistance + 1;
      var bestCount = -1;
      Object.keys(candidates).forEach(function (candidate) {
        if (word.length === 3 && candidate.length !== 3) return;
        if (Math.abs(candidate.length - word.length) > maxDistance) return;
        var distance = editDistance(word, candidate, maxDistance);
        if (
          distance < bestDistance ||
          (distance === bestDistance && candidates[candidate] > bestCount)
        ) {
          bestTerm = candidate;
          bestDistance = distance;
          bestCount = candidates[candidate];
        }
      });
      if (!bestTerm || bestDistance > maxDistance) return word;
      changed = true;
      return bestTerm;
    });

    return changed ? corrected.join(" ") : "";
  }

  var api = { suggest: suggest, isStopword: function (word) { return Boolean(STOPWORDS[word]); } };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.SearchSuggestions = api;
})();
