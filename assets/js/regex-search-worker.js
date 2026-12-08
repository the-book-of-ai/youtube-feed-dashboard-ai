"use strict";

var cachedIndexUrl = null;
var cachedSegments = null;

function parsePattern(query) {
  if (query.length > 200) {
    throw new Error("Regular expressions must be 200 characters or fewer.");
  }
  var source = query;
  var flags = "";
  var delimited = query.match(/^\/([\s\S]*)\/([a-z]*)$/);
  if (delimited) {
    source = delimited[1];
    flags = delimited[2];
  }
  if (/[^dgimsuvy]/.test(flags)) {
    throw new Error("Unsupported regular expression flag.");
  }
  return new RegExp(source, flags);
}

self.onmessage = async function (event) {
  var requestToken = event.data.requestToken;
  var query = String(event.data.query || "");
  var expression;
  try {
    expression = parsePattern(query);
  } catch (error) {
    self.postMessage({
      requestToken: requestToken,
      invalidPattern: true,
      error: error.message || "Invalid regular expression.",
    });
    return;
  }

  try {
    var scope = event.data.scope || "transcripts";
    var segments = [];
    if (scope !== "title") {
      if (cachedSegments && cachedIndexUrl === event.data.indexUrl) {
        segments = cachedSegments;
      } else {
        var response = await fetch(event.data.indexUrl, { cache: "force-cache" });
        if (!response.ok) throw new Error("Transcript index returned HTTP " + response.status);
        var payload = await response.json();
        if (!Array.isArray(payload.segments)) throw new Error("Invalid transcript index.");
        cachedIndexUrl = event.data.indexUrl;
        cachedSegments = payload.segments;
        segments = cachedSegments;
      }
    }
    var videos = event.data.videos || [];
    var allowedIds = event.data.allowedIds ? new Set(event.data.allowedIds) : null;
    var maxPerVideo = Number(event.data.maxPerVideo) > 0 ? Number(event.data.maxPerVideo) : 5;
    var titles = [];
    var results = [];
    var perVideoCounts = Object.create(null);
    var truncated = false;
    self.postMessage({ requestToken: requestToken, ready: true });

    if (scope !== "transcripts") {
      for (var videoIndex = 0; videoIndex < videos.length; videoIndex += 1) {
        var video = videos[videoIndex];
        expression.lastIndex = 0;
        if (expression.test([video.title, video.channel, video.description].join(" "))) {
          titles.push(video);
        }
      }
    }

    for (var index = 0; index < segments.length; index += 1) {
      var segment = segments[index];
      if (allowedIds && !allowedIds.has(segment.video_id)) continue;
      if ((perVideoCounts[segment.video_id] || 0) >= maxPerVideo) continue;
      expression.lastIndex = 0;
      var match = expression.exec(segment.text);
      if (!match) continue;
      if (results.length === 50) {
        truncated = true;
        break;
      }
      perVideoCounts[segment.video_id] = (perVideoCounts[segment.video_id] || 0) + 1;
      results.push({
        videoId: segment.video_id,
        title: segment.title,
        channel: segment.channel,
        seconds: segment.seconds,
        text: segment.text,
        matchStart: match.index,
        matchEnd: match.index + match[0].length,
      });
    }

    self.postMessage({
      requestToken: requestToken,
      titles: titles,
      results: results,
      truncated: truncated,
    });
  } catch (error) {
    self.postMessage({
      requestToken: requestToken,
      error: error.message || "Transcript regex search failed.",
    });
  }
};
