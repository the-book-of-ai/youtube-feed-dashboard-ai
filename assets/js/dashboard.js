(function () {
  "use strict";

  var TZ = "America/Los_Angeles";
  var dashboard = document.getElementById("dashboard");
  if (!dashboard) return;

  var masthead = document.querySelector(".masthead");
  var mastheadInner = masthead && masthead.querySelector(".masthead__inner-wrap");
  var appearance = dashboard.querySelector(".dashboard-appearance");
  if (mastheadInner && appearance) {
    masthead.classList.add("masthead--dashboard");
    mastheadInner.append(appearance);
  }

  var indexData = null;
  var searchData = null;
  var pagefindApi = null;
  var pagefindPromise = null;
  var transcriptVocabularyPromise = null;
  var regexWorker = null;
  var regexWorkerBusy = false;
  var searchDebounceTimer = null;
  var regexDebounceTimer = null;
  var regexRequestTimer = null;
  var searchScope = "all";
  var regexMode = false;
  var currentDate = null;
  var requestToken = 0;
  var searchRequestToken = 0;
  var TITLE_PAGE_SIZE = 48;

  function siteRoot() {
    var raw = dashboard.getAttribute("data-baseurl") || "";
    if (!raw || raw === "/") return "";
    return raw.replace(/\/$/, "");
  }

  function dataUrl(path) {
    return siteRoot() + "/assets/data/" + path;
  }

  function todayISO() {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    var bag = {};
    parts.forEach(function (part) {
      bag[part.type] = part.value;
    });
    return bag.year + "-" + bag.month + "-" + bag.day;
  }

  function isISODate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split("-").map(Number);
    var utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return (
      utc.getUTCFullYear() === parts[0] &&
      utc.getUTCMonth() === parts[1] - 1 &&
      utc.getUTCDate() === parts[2]
    );
  }

  function addDays(isoDate, delta) {
    var parts = isoDate.split("-").map(Number);
    var utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta));
    var month = String(utc.getUTCMonth() + 1).padStart(2, "0");
    var day = String(utc.getUTCDate()).padStart(2, "0");
    return utc.getUTCFullYear() + "-" + month + "-" + day;
  }

  function formatLong(isoDate) {
    var parts = isoDate.split("-").map(Number);
    var noon = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 20));
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(noon);
  }

  function formatTime(iso) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  }

  function formatStamp(iso) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  }

  function navDays() {
    var today = todayISO();
    var set = {};
    var stored = (indexData && indexData.days) || [];
    stored.forEach(function (day) {
      if (isISODate(day)) set[day] = true;
    });
    set[today] = true;
    set[addDays(today, -1)] = true;
    return Object.keys(set).sort().reverse();
  }

  function clampDate(date) {
    var days = navDays();
    if (!days.length) return todayISO();
    if (date > days[0]) return days[0];
    if (date < days[days.length - 1]) return days[days.length - 1];
    return date;
  }

  function kickerFor(date) {
    var today = todayISO();
    if (date === today) return "Today";
    if (date === addDays(today, -1)) return "Yesterday";
    if (date > today) return "Upcoming";
    return "Earlier";
  }

  function optionLabel(date) {
    var today = todayISO();
    var label = formatLong(date);
    if (date === today) return label + " (today)";
    if (date === addDays(today, -1)) return label + " (yesterday)";
    return label;
  }

  function safeHttps(url, kind) {
    try {
      var parsed = new URL(url);
    } catch (error) {
      return "";
    }
    if (parsed.protocol !== "https:") return "";
    var host = parsed.hostname.toLowerCase();
    if (kind === "video") {
      if (host === "www.youtube.com" || host === "youtube.com" || host === "youtu.be") {
        return parsed.href;
      }
      return "";
    }
    if (kind === "image") {
      if (host === "ytimg.com" || host.endsWith(".ytimg.com") || host.endsWith(".googleusercontent.com")) {
        return parsed.href;
      }
      return "";
    }
    if (kind === "channel") {
      if (host === "www.youtube.com" || host === "youtube.com") return parsed.href;
    }
    return "";
  }

  function applyTheme(mode, persist) {
    var link = document.getElementById("dark-theme");
    if (link) {
      if (mode === "dark") link.media = "all";
      else if (mode === "light") link.media = "not all";
      else link.media = "(prefers-color-scheme: dark)";
    }
    document.documentElement.style.colorScheme =
      mode === "dark" ? "dark" : mode === "light" ? "light" : "light dark";
    document.documentElement.setAttribute("data-theme", mode);
    if (persist) {
      try {
        localStorage.setItem("yt-feed-theme", mode);
      } catch (error) {}
    }
    document.querySelectorAll(".dashboard-appearance [data-theme]").forEach(function (button) {
      var active = button.getAttribute("data-theme") === mode;
      button.classList.toggle("btn--primary", active);
      button.classList.toggle("btn--light-outline", !active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function showMessage(text, kind) {
    var box = document.getElementById("dashboard-message");
    box.replaceChildren();
    if (!text) return;
    var note = document.createElement("p");
    note.className = "notice notice--" + (kind || "info");
    note.textContent = text;
    box.append(note);
  }

  function showSkeletons(message) {
    var grid = document.getElementById("video-grid");
    document.getElementById("day-summary").textContent = message;
    grid.setAttribute("aria-busy", "true");
    grid.replaceChildren();
    var list = document.createElement("ul");
    list.className = "video-grid dashboard-skeletons";
    list.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 4; i++) {
      var item = document.createElement("li");
      item.className = "video-card dashboard-skeleton";
      var thumb = document.createElement("span");
      thumb.className = "video-card__thumb";
      var body = document.createElement("span");
      body.className = "video-card__body";
      var line = document.createElement("span");
      line.className = "dashboard-skeleton__line";
      var shortLine = document.createElement("span");
      shortLine.className = "dashboard-skeleton__line dashboard-skeleton__line--short";
      body.append(line, shortLine);
      item.append(thumb, body);
      list.append(item);
    }
    grid.append(list);
  }

  function showEmpty(message, actionLabel, action) {
    var grid = document.getElementById("video-grid");
    grid.setAttribute("aria-busy", "false");
    grid.replaceChildren();
    document.getElementById("day-summary").textContent = message;
    if (!actionLabel) return;
    var container = document.createElement("div");
    container.className = "dashboard-empty";
    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--light-outline";
    button.textContent = actionLabel;
    button.addEventListener("click", action);
    container.append(button);
    grid.append(container);
    return container;
  }

  function localSearchVocabulary(videos) {
    var counts = Object.create(null);
    var isStopword = window.SearchSuggestions && window.SearchSuggestions.isStopword;
    (videos || []).forEach(function (video) {
      var text = [video.title, video.channel, video.description].join(" ");
      normalizeSearchText(text).split(/[^a-z0-9]+/).forEach(function (term) {
        if (term.length >= 3 && (!isStopword || !isStopword(term))) {
          counts[term] = (counts[term] || 0) + 1;
        }
      });
    });
    return Object.keys(counts).map(function (term) {
      return { term: term, count: counts[term] };
    });
  }

  function loadTranscriptVocabulary() {
    if (!transcriptVocabularyPromise) {
      transcriptVocabularyPromise = fetch(siteRoot() + "/transcript-search/search-vocabulary.json")
        .then(function (response) {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.json();
        })
        .then(function (data) {
          if (!data || !Array.isArray(data.terms)) {
            throw new Error("Transcript search vocabulary has an invalid format.");
          }
          return {
            terms: data.terms,
            themes: data.themes && typeof data.themes === "object" ? data.themes : {},
          };
        })
        .catch(function (error) {
          transcriptVocabularyPromise = null;
          throw error;
        });
    }
    return transcriptVocabularyPromise;
  }

  function showSearchEmpty(query, token, videos, suggestionsEnabled, selectedTheme) {
    var message = searchScope === "title" ? "No matching videos." :
      searchScope === "transcripts" ? "No matching transcript passages." :
      "No matching videos or transcript passages.";
    var container = showEmpty(message, "Clear filters", function () {
      document.getElementById("search-clear").click();
    });
    if (suggestionsEnabled === false || !window.SearchSuggestions) return;
    var metadataVocabulary = localSearchVocabulary(videos);
    var transcriptVocabulary = searchScope === "title"
      ? Promise.resolve({ terms: [], themes: {} })
      : loadTranscriptVocabulary();
    transcriptVocabulary
      .then(function (vocab) {
        if (token !== searchRequestToken) return;
        var themeTerms = selectedTheme && vocab.themes && Array.isArray(vocab.themes[selectedTheme])
          ? vocab.themes[selectedTheme]
          : vocab.terms;
        var suggestion = window.SearchSuggestions.suggest(
          query,
          metadataVocabulary.concat(themeTerms)
        );
        appendSearchSuggestion(container, suggestion, token);
      })
      .catch(function (error) {
        if (token !== searchRequestToken) return;
        console.warn("Transcript spelling vocabulary unavailable; falling back to catalog terms.", error);
        appendSearchSuggestion(
          container,
          window.SearchSuggestions.suggest(query, metadataVocabulary),
          token
        );
      });
  }

  function appendSearchSuggestion(container, suggestion, token) {
    if (!suggestion || token !== searchRequestToken) return;
    var suggestionButton = document.createElement("button");
    suggestionButton.type = "button";
    suggestionButton.className = "btn btn--light-outline";
    suggestionButton.textContent = "Did you mean “" + suggestion + "”?";
    suggestionButton.setAttribute("aria-label", "Search instead for " + suggestion);
    suggestionButton.addEventListener("click", function () {
      var input = document.getElementById("search-query");
      input.value = suggestion;
      document.getElementById("search-clear").hidden = false;
      renderSearchResults(suggestion, { historyMode: "push" });
      input.focus({ preventScroll: true });
    });
    var suggestionNote = document.createElement("p");
    suggestionNote.append(suggestionButton);
    container.append(suggestionNote);
  }

  function fillSelect(date) {
    var select = document.getElementById("day-jump");
    var days = navDays();
    if (days.indexOf(date) === -1) {
      days = days.concat([date]).sort().reverse();
    }
    select.replaceChildren();
    days.forEach(function (day) {
      var option = document.createElement("option");
      option.value = day;
      option.textContent = optionLabel(day);
      select.append(option);
    });
    select.value = date;
  }

  function neighbors(date) {
    var days = navDays();
    var newer = null;
    var older = null;
    for (var i = 0; i < days.length; i++) {
      if (days[i] > date) newer = days[i];
      if (days[i] < date) {
        older = days[i];
        break;
      }
    }
    return { newer: newer, older: older };
  }

  function updateChrome(date) {
    var beside = neighbors(date);
    document.getElementById("day-kicker").textContent = kickerFor(date);
    document.getElementById("current-date").textContent = formatLong(date);
    document.title = formatLong(date) + " · YouTube feed";
    var prev = document.getElementById("prev-day");
    var next = document.getElementById("next-day");
    var todayBtn = document.getElementById("today-day");
    var onToday = date === todayISO();
    prev.textContent = onToday ? "← Yesterday" : "← Previous day";
    prev.disabled = !beside.older;
    next.disabled = !beside.newer;
    todayBtn.disabled = onToday;
    if (onToday) todayBtn.setAttribute("aria-current", "date");
    else todayBtn.removeAttribute("aria-current");
    fillSelect(date);
  }

  function renderVideos(videos) {
    var grid = document.getElementById("video-grid");
    grid.replaceChildren();
    if (!videos.length) return;
    var list = document.createElement("ul");
    list.className = "video-grid";
    videos.forEach(function (video) {
      var watch = safeHttps(video.url, "video");
      if (!watch && video.id) watch = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id);
      var thumb = safeHttps(video.thumbnail, "image");
      if (!thumb && video.id) thumb = "https://i.ytimg.com/vi/" + encodeURIComponent(video.id) + "/hqdefault.jpg";
      var item = document.createElement("li");
      item.className = "video-card";
      var link = document.createElement("a");
      link.className = "video-card__link";
      link.href = watch || "https://www.youtube.com/";
      var frame = document.createElement("span");
      frame.className = "video-card__thumb";
      if (thumb) {
        var img = document.createElement("img");
        img.src = thumb;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        frame.append(img);
      }
      var body = document.createElement("span");
      body.className = "video-card__body";
      var title = document.createElement("h3");
      title.className = "video-card__title";
      title.textContent = video.title || "Untitled video";
      var channel = document.createElement("p");
      channel.className = "video-card__channel";
      channel.textContent = video.channel || "Unknown channel";
      var time = document.createElement("p");
      time.className = "video-card__time";
      var stamp = formatTime(video.published);
      if (video.published) {
        var timeEl = document.createElement("time");
        timeEl.dateTime = video.published;
        timeEl.textContent = stamp || video.published;
        time.append(timeEl);
      }
      body.append(title, channel, time);
      link.append(frame, body);
      item.append(link);
      list.append(item);
    });
    grid.append(list);
  }

  function normalizeSearchText(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function loadPagefind() {
    if (pagefindApi) return Promise.resolve(pagefindApi);
    if (!pagefindPromise) {
      pagefindPromise = import(siteRoot() + "/pagefind/pagefind.js")
        .then(function (api) {
          pagefindApi = api;
          return api;
        })
        .catch(function (error) {
          pagefindPromise = null;
          throw error;
        });
    }
    return pagefindPromise;
  }

  function cancelPlainSearch() {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }

  function cancelRegexSearch(forceTerminate) {
    if (regexDebounceTimer) clearTimeout(regexDebounceTimer);
    if (regexRequestTimer) clearTimeout(regexRequestTimer);
    if (regexWorker && (forceTerminate || regexWorkerBusy)) {
      regexWorker.terminate();
      regexWorker = null;
      regexWorkerBusy = false;
    }
    regexDebounceTimer = null;
    regexRequestTimer = null;
  }

  function appendSanitizedExcerpt(target, rawHtml) {
    var htmlText = String(rawHtml || "");
    if (!htmlText) return;
    if (typeof DOMParser !== "function") {
      target.textContent = htmlText.replace(/<[^>]+>/g, "");
      return;
    }
    var parsed = new DOMParser().parseFromString(htmlText, "text/html");
    function appendNodes(parent, destination) {
      Array.prototype.forEach.call(parent.childNodes, function (node) {
        if (node.nodeType === 3) {
          destination.append(document.createTextNode(node.nodeValue || ""));
        } else if (node.nodeType === 1) {
          if (node.nodeName === "MARK") {
            var mark = document.createElement("mark");
            mark.textContent = node.textContent || "";
            destination.append(mark);
          } else {
            appendNodes(node, destination);
          }
        }
      });
    }
    appendNodes(parsed.body, target);
  }

  function appendTranscriptMatches(matches, document, allowedIds) {
    if (allowedIds && !allowedIds.has(document.meta && document.meta.video_id)) return;
    var subResults = Array.isArray(document.sub_results) ? document.sub_results : [];
    if (subResults.length) {
      subResults.slice(0, 5).forEach(function (subResult) {
        if (matches.length >= 20) return;
        matches.push({
          title: document.meta && document.meta.title,
          channel: document.meta && document.meta.channel,
          videoId: document.meta && document.meta.video_id,
          url: subResult.url,
          excerpt: subResult.excerpt,
        });
      });
    } else if (matches.length < 20) {
      matches.push({
        title: document.meta && document.meta.title,
        channel: document.meta && document.meta.channel,
        videoId: document.meta && document.meta.video_id,
        url: document.url,
        excerpt: document.excerpt,
      });
    }
  }

  async function collectTranscriptMatches(results, allowedIds, token) {
    var matches = [];
    var batchSize = allowedIds ? 15 : 10;
    for (var offset = 0; offset < results.length && matches.length < 20; offset += batchSize) {
      if (token !== searchRequestToken || regexMode || searchScope === "title") return null;
      var batch = results.slice(offset, offset + batchSize);
      var documents = await Promise.all(batch.map(function (result) {
        return result.data();
      }));
      if (token !== searchRequestToken || regexMode || searchScope === "title") return null;
      for (var i = 0; i < documents.length && matches.length < 20; i += 1) {
        appendTranscriptMatches(matches, documents[i], allowedIds);
      }
    }
    return matches;
  }

  function renderTranscriptResults(query, token, titles, allowedIds, eligible, selectedTheme) {
    var grid = document.getElementById("video-grid");
    var summary = document.getElementById("day-summary");
    if (!query) {
      summary.textContent = "";
      if (currentDate) showDate(currentDate, false);
      return;
    }
    if (allowedIds && allowedIds.size === 0) {
      if (!titles.length) {
        showSearchEmpty(query, token, eligible, true, selectedTheme);
      }
      return;
    }
    showSkeletons("Searching transcripts…");
    showMessage("");

    loadPagefind()
      .then(function (api) {
        return api.search(query);
      })
      .then(function (search) {
        if (token !== searchRequestToken || regexMode || searchScope === "title") return null;
        return collectTranscriptMatches(search.results || [], allowedIds, token);
      })
      .then(function (matches) {
        if (matches === null) return;
        if (token !== searchRequestToken || regexMode || searchScope === "title") return;
        if (!titles.length && !matches.length) {
          showSearchEmpty(query, token, eligible, true, selectedTheme);
          return;
        }
        if (searchScope === "transcripts") {
          summary.textContent = matches.length +
            (matches.length === 20 ? " transcript matches shown (limit 20)." :
              matches.length === 1 ? " transcript match." : " transcript matches.");
        } else {
          summary.textContent = titles.length + " title matches; " + matches.length +
            (matches.length === 20 ? " transcript matches shown (limit 20)." : " transcript matches.");
        }
        grid.replaceChildren();
        grid.setAttribute("aria-busy", "false");
        renderTitleVideos(titles);
        if (!matches.length) return;

        var list = document.createElement("ul");
        list.className = "transcript-results";
        matches.forEach(function (match) {
          var item = document.createElement("li");
          item.className = "transcript-result";
          var secondsMatch = String(match.url || "").match(/#at-(\d+)$/);
          var seconds = secondsMatch ? Number(secondsMatch[1]) : 0;
          var videoId = String(match.videoId || "");
          var link = document.createElement("a");
          link.className = "transcript-result__title";
          link.textContent = match.title || "Untitled video";
          if (/^[A-Za-z0-9_-]+$/.test(videoId)) {
            link.href =
              "https://www.youtube.com/watch?v=" +
              encodeURIComponent(videoId) +
              "&t=" +
              seconds +
              "s";
          } else {
            link.href = "https://www.youtube.com/";
          }
          var channel = document.createElement("p");
          channel.className = "transcript-result__channel";
          channel.textContent = match.channel || "Transcript";
          var excerpt = document.createElement("p");
          excerpt.className = "transcript-result__excerpt";
          appendSanitizedExcerpt(excerpt, match.excerpt);
          item.append(link, channel, excerpt);
          list.append(item);
        });
        grid.append(list);
      })
      .catch(function (error) {
        if (token !== searchRequestToken || regexMode || searchScope === "title") return;
        console.error("Transcript search failed:", error);
        grid.setAttribute("aria-busy", "false");
        grid.replaceChildren();
        renderTitleVideos(titles);
        summary.textContent = titles.length
          ? titles.length + " title matches; transcript search is unavailable."
          : "Transcript search couldn't be loaded.";
        showMessage("Transcript search isn't available right now. Please try again later.", "warning");
      });
  }

  function renderRegexResults(query, token, videos, allowedIds, selectedTheme) {
    var grid = document.getElementById("video-grid");
    var summary = document.getElementById("day-summary");
    cancelRegexSearch(false);
    if (!query) {
      summary.textContent = "";
      grid.replaceChildren();
      if (currentDate) showDate(currentDate, false);
      return;
    }

    showSkeletons("Searching…");
    showMessage("");
    regexDebounceTimer = setTimeout(function () {
      if (!regexWorker) {
        regexWorker = new Worker(siteRoot() + "/assets/js/regex-search-worker.js");
      }
      regexWorkerBusy = true;
      regexWorker.onmessage = function (event) {
        if (event.data.requestToken !== token || token !== searchRequestToken || !regexMode) return;
        if (regexRequestTimer) clearTimeout(regexRequestTimer);
        regexRequestTimer = null;
        if (event.data.ready) {
          regexRequestTimer = setTimeout(function () {
            if (token !== searchRequestToken || !regexMode) return;
            if (regexWorker) regexWorker.terminate();
            regexWorker = null;
            regexWorkerBusy = false;
            regexRequestTimer = null;
            grid.setAttribute("aria-busy", "false");
            grid.replaceChildren();
            summary.textContent = "Regular expression took too long to search.";
            showMessage("Try a simpler pattern and search again.", "warning");
          }, 1500);
          return;
        }
        regexWorkerBusy = false;
        if (event.data.error) {
          grid.setAttribute("aria-busy", "false");
          grid.replaceChildren();
          summary.textContent = event.data.invalidPattern
            ? "Invalid regular expression."
            : "Transcript search couldn't be loaded.";
          showMessage(
            event.data.error || "Transcript search isn't available right now.",
            "warning"
          );
          return;
        }

        var matches = event.data.results || [];
        var titles = event.data.titles || [];
        if (!matches.length && !titles.length) {
          showSearchEmpty(query, token, videos, false, selectedTheme);
          return;
        }
        if (searchScope === "title") {
          summary.textContent = titles.length + (titles.length === 1 ? " search result." : " search results.");
        } else if (searchScope === "transcripts") {
          summary.textContent = event.data.truncated
            ? "Showing the first 50 transcript matches."
            : matches.length + (matches.length === 1 ? " transcript match." : " transcript matches.");
        } else {
          summary.textContent = event.data.truncated
            ? titles.length + " title matches; showing the first 50 transcript matches."
            : titles.length + " title matches; " + matches.length + " transcript matches.";
        }
        grid.replaceChildren();
        grid.setAttribute("aria-busy", "false");
        renderTitleVideos(titles);
        if (!matches.length) return;

        var list = document.createElement("ul");
        list.className = "transcript-results";
        matches.forEach(function (match) {
          var item = document.createElement("li");
          item.className = "transcript-result";
          var link = document.createElement("a");
          link.className = "transcript-result__title";
          link.textContent = match.title || "Untitled video";
          if (/^[A-Za-z0-9_-]+$/.test(match.videoId || "")) {
            link.href =
              "https://www.youtube.com/watch?v=" +
              encodeURIComponent(match.videoId) +
              "&t=" +
              Number(match.seconds || 0) +
              "s";
          } else {
            link.href = "https://www.youtube.com/";
          }
          var channel = document.createElement("p");
          channel.className = "transcript-result__channel";
          channel.textContent = match.channel || "Transcript";
          var excerpt = document.createElement("p");
          excerpt.className = "transcript-result__excerpt";
          var text = String(match.text || "");
          var matchStart = Number(match.matchStart || 0);
          var matchEnd = Number(match.matchEnd || 0);
          var start = Math.max(0, matchStart - 100);
          var end = Math.min(text.length, matchEnd + 160);
          if (start > 0) excerpt.append(document.createTextNode("…"));
          excerpt.append(document.createTextNode(text.slice(start, matchStart)));
          if (matchEnd > matchStart) {
            var highlighted = document.createElement("mark");
            highlighted.textContent = text.slice(matchStart, matchEnd);
            excerpt.append(highlighted);
          }
          excerpt.append(document.createTextNode(text.slice(matchEnd, end)));
          if (end < text.length) excerpt.append(document.createTextNode("…"));
          item.append(link, channel, excerpt);
          list.append(item);
        });
        grid.append(list);
      };
      regexWorker.onerror = function (event) {
        if (regexRequestTimer) clearTimeout(regexRequestTimer);
        regexRequestTimer = null;
        if (regexWorker) regexWorker.terminate();
        regexWorker = null;
        regexWorkerBusy = false;
        if (token !== searchRequestToken || !regexMode) return;
        console.error("Transcript regex search failed:", event.message);
        grid.setAttribute("aria-busy", "false");
        grid.replaceChildren();
        summary.textContent = "Transcript search couldn't be loaded.";
        showMessage("Transcript search isn't available right now. Please try again later.", "warning");
      };
      regexWorker.postMessage({
        requestToken: token,
        query: query,
        scope: searchScope,
        videos: videos,
        allowedIds: allowedIds ? Array.from(allowedIds) : null,
        indexUrl: siteRoot() + "/transcript-search/regex-index.json",
      });
      regexRequestTimer = setTimeout(function () {
        if (token !== searchRequestToken || !regexMode) return;
        if (regexWorker) regexWorker.terminate();
        regexWorker = null;
        regexWorkerBusy = false;
        regexRequestTimer = null;
        grid.setAttribute("aria-busy", "false");
        grid.replaceChildren();
        summary.textContent = "Transcript search couldn't be loaded.";
        showMessage("Transcript search took too long to load. Please try again later.", "warning");
      }, 15000);
    }, 250);
  }

  function syncSearchUrl(query, selectedTheme, historyMode) {
    if (historyMode === "none") return;
    var params = new URLSearchParams();
    var trimmed = String(query || "").trim();
    if (trimmed) params.set("q", trimmed);
    if (searchScope !== "all") params.set("scope", searchScope);
    if (selectedTheme) params.set("theme", selectedTheme);
    if (regexMode && trimmed) params.set("regex", "1");
    var searchString = params.toString();
    var next = location.pathname + (searchString ? "?" + searchString : "");
    var current = location.pathname + location.search + location.hash;
    if (next !== current) {
      if (historyMode === "push") history.pushState({ search: searchString }, "", next);
      else history.replaceState({ search: searchString }, "", next);
    }
  }

  function renderSearchResults(query, options) {
    var historyMode = options && options.historyMode ? options.historyMode : "replace";
    var grid = document.getElementById("video-grid");
    var summary = document.getElementById("day-summary");
    var normalized = normalizeSearchText(query);
    var token = ++searchRequestToken;
    ++requestToken;
    showMessage("");
    cancelPlainSearch();
    cancelRegexSearch(false);
    var themeFilter = document.getElementById("theme-filter");
    var selectedTheme = themeFilter ? themeFilter.value : "";
    if (!normalized && !selectedTheme) {
      summary.textContent = "";
      if (currentDate) showDate(currentDate, true);
      return;
    }
    syncSearchUrl(query, selectedTheme, historyMode);
    if (!searchData) {
      grid.setAttribute("aria-busy", "false");
      grid.replaceChildren();
      summary.textContent = "Search index couldn't be loaded.";
      showMessage("The video search index is unavailable. Please try again later.", "warning");
      return;
    }
    var eligible = (searchData.videos || []).filter(function (video) {
      return !selectedTheme || (video.themes || []).indexOf(selectedTheme) !== -1;
    });
    var allowedIds = selectedTheme
      ? new Set(eligible.map(function (video) { return video.id; }))
      : null;
    if (regexMode && query.trim()) {
      renderRegexResults(query.trim(), token, eligible, allowedIds, selectedTheme);
      return;
    }
    var videos = searchScope === "transcripts" ? [] : (
      normalized
        ? (window.CatalogSearch
          ? window.CatalogSearch.search(eligible, query)
          : eligible.filter(function (video) {
            var haystack = normalizeSearchText(
              video.title + " " + video.channel + " " + (video.description || "")
            );
            return normalized.split(" ").every(function (term) {
              return haystack.indexOf(term) !== -1;
            });
          }))
        : eligible
    );
    if (normalized && searchScope !== "title") {
      renderTranscriptResults(normalized, token, videos, allowedIds, eligible, selectedTheme);
      return;
    }
    if (!normalized && searchScope === "transcripts") {
      showEmpty("Enter a search term to find transcript passages.", "Clear filters", function () {
        document.getElementById("search-clear").click();
      });
      return;
    }
    if (!videos.length) {
      showSearchEmpty(normalized, token, eligible, true, selectedTheme);
      return;
    }
    summary.textContent = videos.length
      ? videos.length + (videos.length === 1 ? " search result." : " search results.")
      : "No matching videos.";
    grid.replaceChildren();
    grid.setAttribute("aria-busy", "false");
    renderTitleVideos(videos);
  }

  function createTitleVideoCard(video) {
    var watch = safeHttps(video.url, "video");
    if (!watch && video.id) watch = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id);
    var thumb = safeHttps(video.thumbnail, "image");
    var item = document.createElement("li");
    item.className = "video-card";
    var link = document.createElement("a");
    link.className = "video-card__link";
    link.href = watch || "https://www.youtube.com/";
    var frame = document.createElement("span");
    frame.className = "video-card__thumb";
    if (thumb) {
      var img = document.createElement("img");
      img.src = thumb;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      frame.append(img);
    }
    var body = document.createElement("span");
    body.className = "video-card__body";
    var title = document.createElement("h3");
    title.className = "video-card__title";
    title.textContent = video.title || "Untitled video";
    var channel = document.createElement("p");
    channel.className = "video-card__channel";
    channel.textContent = video.channel || "Unknown channel";
    var date = document.createElement("p");
    date.className = "video-card__time";
    date.textContent = video.date ? formatLong(video.date) : "";
    body.append(title, channel, date);
    link.append(frame, body);
    item.append(link);
    return item;
  }

  function renderTitleVideos(videos) {
    var grid = document.getElementById("video-grid");
    if (!videos.length) return;

    var list = document.createElement("ul");
    list.className = "video-grid";
    var rendered = 0;

    function appendBatch() {
      var nextEnd = Math.min(videos.length, rendered + TITLE_PAGE_SIZE);
      for (; rendered < nextEnd; rendered += 1) {
        list.append(createTitleVideoCard(videos[rendered]));
      }
    }

    appendBatch();
    grid.append(list);

    if (rendered < videos.length) {
      var moreWrap = document.createElement("div");
      moreWrap.className = "dashboard-more";
      var moreButton = document.createElement("button");
      moreButton.type = "button";
      moreButton.className = "btn btn--light-outline";
      function updateLabel() {
        var remaining = videos.length - rendered;
        moreButton.textContent = "Show more videos (" + remaining + " remaining)";
      }
      updateLabel();
      moreButton.addEventListener("click", function () {
        appendBatch();
        if (rendered >= videos.length) {
          moreWrap.remove();
        } else {
          updateLabel();
        }
      });
      moreWrap.append(moreButton);
      grid.append(moreWrap);
    }
  }

  function renderChannels() {
    var channels = (indexData && indexData.channels) || [];
    var failed = channels.filter(function (channel) {
      return channel.status === "error";
    }).length;
    var summary = document.getElementById("channel-summary");
    summary.textContent =
      "Channel feeds (" + channels.length + (failed ? ", " + failed + " failed" : "") + ")";
    var list = document.getElementById("channel-list");
    list.replaceChildren();
    channels.forEach(function (channel) {
      var item = document.createElement("li");
      if (channel.status === "error") item.className = "channel-error";
      var name = channel.name || channel.channel_id || "Channel";
      var channelUrl = "";
      if (channel.channel_id && /^[A-Za-z0-9_-]+$/.test(channel.channel_id)) {
        channelUrl = "https://www.youtube.com/channel/" + channel.channel_id;
      }
      if (channelUrl) {
        var link = document.createElement("a");
        link.href = channelUrl;
        link.textContent = name;
        item.append(link);
      } else {
        item.append(document.createTextNode(name));
      }
      var detail = " — ";
      if (channel.status === "ok") detail += (channel.videos || 0) + " in the latest feed";
      else if (channel.status === "empty") detail += "feed returned no videos";
      else detail += channel.error || "feed failed";
      item.append(document.createTextNode(detail));
      if (channel.feed_url && safeHttps(channel.feed_url, "video")) {
        item.append(document.createTextNode(" "));
        var feed = document.createElement("a");
        feed.href = channel.feed_url;
        feed.textContent = "XML";
        item.append(feed);
      }
      list.append(item);
    });
    if (failed) document.getElementById("channel-health").open = true;
    var updated = document.getElementById("updated-at");
    if (indexData && indexData.generated_at) {
      updated.textContent = "Feed data last updated " + formatStamp(indexData.generated_at) + ".";
    }
  }

  function sortVideos(videos) {
    return videos.slice().sort(function (a, b) {
      var left = Date.parse(a.published || "") || 0;
      var right = Date.parse(b.published || "") || 0;
      if (right !== left) return right - left;
      return String(a.id || "").localeCompare(String(b.id || ""));
    });
  }

  async function loadDay(date) {
    var response = await fetch(dataUrl("days/" + date + ".json"), { cache: "no-cache" });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error("HTTP " + response.status);
    var payload = await response.json();
    var videos = payload && Array.isArray(payload.videos) ? payload.videos : [];
    return sortVideos(videos);
  }

  function setUrl(date) {
    var hash = date === todayISO() ? "" : "#" + date;
    var next = location.pathname + hash;
    var current = location.pathname + location.search + location.hash;
    if (next !== current) history.pushState({ date: date }, "", next);
  }

  async function showDate(date, push) {
    ++searchRequestToken;
    cancelPlainSearch();
    cancelRegexSearch(false);
    date = clampDate(date);
    currentDate = date;
    updateChrome(date);
    if (push) setUrl(date);
    var token = ++requestToken;
    showMessage("");
    showSkeletons("Loading videos…");
    try {
      var videos = await loadDay(date);
      if (token !== requestToken) return;
      if (!videos.length) {
        var older = neighbors(date).older;
        showEmpty(
          date === todayISO() ? "No videos yet for today." : "No videos published on this day.",
          older ? (date === todayISO() ? "Jump to Yesterday" : "Previous day") : "Go to Today",
          function () { showDate(older || todayISO(), true); }
        );
        return;
      }
      document.getElementById("day-summary").textContent =
        videos.length + (videos.length === 1 ? " video." : " videos.");
      document.getElementById("video-grid").setAttribute("aria-busy", "false");
      renderVideos(videos);
    } catch (error) {
      if (token !== requestToken) return;
      document.getElementById("day-summary").textContent = "";
      document.getElementById("video-grid").setAttribute("aria-busy", "false");
      document.getElementById("video-grid").replaceChildren();
      showMessage("Couldn't load videos for this day.", "warning");
    }
  }

  function step(delta) {
    var beside = neighbors(currentDate);
    var next = delta > 0 ? beside.newer : beside.older;
    if (next) showDate(next, true);
  }

  function applySearchControls(query, scope, theme, regex) {
    var searchInput = document.getElementById("search-query");
    var searchClear = document.getElementById("search-clear");
    var regexToggle = document.getElementById("search-regex");
    var themeFilter = document.getElementById("theme-filter");
    searchScope = scope === "title" || scope === "transcripts" ? scope : "all";
    regexMode = Boolean(regex);
    searchInput.value = query || "";
    if (themeFilter) {
      var hasOption = Array.prototype.some.call(themeFilter.options, function (option) {
        return option.value === theme;
      });
      themeFilter.value = hasOption ? theme : "";
    }
    regexToggle.setAttribute("aria-pressed", regexMode ? "true" : "false");
    document.querySelectorAll("[data-search-scope]").forEach(function (scopeButton) {
      var active = scopeButton.getAttribute("data-search-scope") === searchScope;
      scopeButton.classList.toggle("btn--primary", active);
      scopeButton.classList.toggle("btn--light-outline", !active);
      scopeButton.setAttribute("aria-pressed", active ? "true" : "false");
    });
    searchInput.placeholder =
      searchScope === "title" ? "Search titles or channels" :
      searchScope === "transcripts" ? "Search transcripts" :
      "Search titles, channels, or transcripts";
    searchClear.hidden = !searchInput.value && !(themeFilter && themeFilter.value);
  }

  function readSearchParams() {
    var params = new URLSearchParams(location.search);
    var q = params.get("q") || "";
    var scope = params.get("scope") || "all";
    var theme = params.get("theme") || "";
    var regex = params.get("regex") === "1";
    return { q: q, scope: scope, theme: theme, regex: regex, active: Boolean(q.trim() || theme) };
  }

  function bind() {
    var searchForm = document.getElementById("dashboard-search");
    var searchInput = document.getElementById("search-query");
    var searchClear = document.getElementById("search-clear");
    var regexToggle = document.getElementById("search-regex");
    var themeFilter = document.getElementById("theme-filter");
    document.querySelectorAll("[data-search-scope]").forEach(function (button) {
      button.addEventListener("click", function () {
        applySearchControls(
          searchInput.value,
          button.getAttribute("data-search-scope"),
          themeFilter.value,
          regexMode
        );
        renderSearchResults(searchInput.value, { historyMode: "push" });
      });
    });
    themeFilter.addEventListener("change", function () {
      searchClear.hidden = !searchInput.value && !themeFilter.value;
      renderSearchResults(searchInput.value, { historyMode: "push" });
    });
    regexToggle.addEventListener("click", function () {
      regexMode = !regexMode;
      regexToggle.setAttribute("aria-pressed", regexMode ? "true" : "false");
      renderSearchResults(searchInput.value, { historyMode: "push" });
    });
    searchForm.addEventListener("submit", function (event) {
      event.preventDefault();
      cancelPlainSearch();
      renderSearchResults(searchInput.value, { historyMode: "push" });
    });
    searchInput.addEventListener("input", function () {
      searchClear.hidden = !searchInput.value && !themeFilter.value;
      cancelPlainSearch();
      if (!searchInput.value.trim() && !themeFilter.value) {
        renderSearchResults("", { historyMode: "replace" });
        return;
      }
      if (regexMode) {
        renderSearchResults(searchInput.value, { historyMode: "replace" });
        return;
      }
      searchDebounceTimer = setTimeout(function () {
        searchDebounceTimer = null;
        renderSearchResults(searchInput.value, { historyMode: "replace" });
      }, 200);
    });
    searchClear.addEventListener("click", function () {
      cancelPlainSearch();
      cancelRegexSearch(false);
      applySearchControls("", "all", "", false);
      showDate(todayISO(), true);
      searchInput.focus();
    });
    document.getElementById("prev-day").addEventListener("click", function () {
      step(-1);
    });
    document.getElementById("today-day").addEventListener("click", function () {
      showDate(todayISO(), true);
    });
    document.getElementById("next-day").addEventListener("click", function () {
      step(1);
    });
    document.getElementById("day-jump").addEventListener("change", function (event) {
      if (isISODate(event.target.value)) showDate(event.target.value, true);
    });
    document.querySelectorAll(".dashboard-appearance [data-theme]").forEach(function (button) {
      button.addEventListener("click", function () {
        applyTheme(button.getAttribute("data-theme"), true);
      });
    });
    window.addEventListener("popstate", function () {
      cancelPlainSearch();
      cancelRegexSearch(false);
      var urlSearch = readSearchParams();
      if (urlSearch.active) {
        applySearchControls(urlSearch.q, urlSearch.scope, urlSearch.theme, urlSearch.regex);
        renderSearchResults(urlSearch.q, { historyMode: "none" });
        return;
      }
      applySearchControls("", "all", "", false);
      var hashed = location.hash.replace(/^#/, "");
      var date = isISODate(hashed) ? hashed : todayISO();
      showDate(date, false);
    });
  }

  async function init() {
    var initial = document.documentElement.getAttribute("data-theme") || "system";
    applyTheme(initial, false);
    bind();
    try {
      var response = await fetch(dataUrl("index.json"), { cache: "no-cache" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      indexData = await response.json();
    } catch (error) {
      document.getElementById("current-date").textContent = formatLong(todayISO());
      document.getElementById("day-summary").textContent = "";
      document.getElementById("video-grid").setAttribute("aria-busy", "false");
      document.getElementById("video-grid").replaceChildren();
      showMessage(
        "Couldn't load the feed index. Run the Update dashboard workflow, or fetch locally with scripts/fetch_feeds.py.",
        "warning"
      );
      return;
    }
    try {
      var searchResponse = await fetch(dataUrl("search-index.json"), { cache: "no-cache" });
      if (!searchResponse.ok) throw new Error("HTTP " + searchResponse.status);
      searchData = await searchResponse.json();
      var themeFilter = document.getElementById("theme-filter");
      (searchData.themes || []).forEach(function (theme) {
        var option = document.createElement("option");
        option.value = theme;
        option.textContent = theme;
        themeFilter.append(option);
      });
    } catch (error) {
      searchData = null;
      console.error("Search index failed to load:", error);
    }
    try {
      renderChannels();
      var hashed = location.hash.replace(/^#/, "");
      var start = isISODate(hashed) ? hashed : todayISO();
      var urlSearch = readSearchParams();
      if (urlSearch.active) {
        applySearchControls(urlSearch.q, urlSearch.scope, urlSearch.theme, urlSearch.regex);
      }
      if (document.getElementById("search-query").value.trim() ||
          document.getElementById("theme-filter").value) {
        currentDate = clampDate(start);
        updateChrome(currentDate);
        renderSearchResults(document.getElementById("search-query").value, { historyMode: "none" });
      } else {
        showDate(start, false);
      }
    } catch (error) {
      showMessage("Couldn't open this day (" + error.message + ").", "warning");
    }
  }

  init();
})();
