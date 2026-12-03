"use strict";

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
  var query = String(event.data.query || "");
  var expression;
  try {
    expression = parsePattern(query);
  } catch (error) {
    self.postMessage({
      invalidPattern: true,
      error: error.message || "Invalid regular expression.",
    });
    return;
  }

  try {
    var response = await fetch(event.data.indexUrl, { cache: "force-cache" });
    if (!response.ok) throw new Error("Transcript index returned HTTP " + response.status);
    var payload = await response.json();
    var segments = Array.isArray(payload.segments) ? payload.segments : [];
    var results = [];
    var truncated = false;
    self.postMessage({ ready: true });

    for (var index = 0; index < segments.length; index += 1) {
      var segment = segments[index];
      expression.lastIndex = 0;
      var match = expression.exec(segment.text);
      if (!match) continue;
      if (results.length === 50) {
        truncated = true;
        break;
      }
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

    self.postMessage({ results: results, truncated: truncated });
  } catch (error) {
    self.postMessage({ error: error.message || "Transcript regex search failed." });
  }
};
