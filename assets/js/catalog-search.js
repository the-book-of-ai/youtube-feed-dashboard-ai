(function () {
  "use strict";

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenize(value) {
    var normalized = normalize(value).replace(/[^a-z0-9]+/g, " ").trim();
    return normalized ? normalized.split(" ") : [];
  }

  function tokenScore(token, fieldTokens, fieldSet, exactWeight, prefixWeight) {
    if (fieldSet.has(token)) return exactWeight;
    if (token.length < 3) return 0;
    for (var i = 0; i < fieldTokens.length; i += 1) {
      if (fieldTokens[i].indexOf(token) === 0) return prefixWeight;
    }
    return 0;
  }

  function scoreVideo(video, queryTokens, queryPhrase) {
    var titleTokens = tokenize(video.title);
    var channelTokens = tokenize(video.channel);
    var descTokens = tokenize(video.description);
    var titleSet = new Set(titleTokens);
    var channelSet = new Set(channelTokens);
    var descSet = new Set(descTokens);

    var score = 0;
    for (var i = 0; i < queryTokens.length; i += 1) {
      var token = queryTokens[i];
      var titlePoints = tokenScore(token, titleTokens, titleSet, 30, 18);
      var channelPoints = tokenScore(token, channelTokens, channelSet, 20, 12);
      var descPoints = tokenScore(token, descTokens, descSet, 8, 4);
      if (!titlePoints && !channelPoints && !descPoints) return 0;
      score += titlePoints + channelPoints + descPoints;
    }

    if (queryTokens.length >= 2) {
      if (titleTokens.join(" ").indexOf(queryPhrase) !== -1) score += 100;
      if (channelTokens.join(" ").indexOf(queryPhrase) !== -1) score += 60;
      if (descTokens.join(" ").indexOf(queryPhrase) !== -1) score += 20;
    }

    return score;
  }

  function search(videos, query) {
    var list = Array.isArray(videos) ? videos : [];
    var queryTokens = tokenize(query);
    if (!queryTokens.length) return list.slice();

    var queryPhrase = queryTokens.join(" ");
    var scored = [];
    for (var i = 0; i < list.length; i += 1) {
      var video = list[i];
      var score = scoreVideo(video, queryTokens, queryPhrase);
      if (score > 0) scored.push({ video: video, score: score });
    }

    scored.sort(function (left, right) {
      if (right.score !== left.score) return right.score - left.score;
      var dateCompare = String(right.video.date || "").localeCompare(String(left.video.date || ""));
      if (dateCompare !== 0) return dateCompare;
      return String(left.video.title || "").localeCompare(String(right.video.title || ""));
    });

    return scored.map(function (entry) {
      return entry.video;
    });
  }

  var api = {
    normalize: normalize,
    tokenize: tokenize,
    search: search,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.CatalogSearch = api;
})();
