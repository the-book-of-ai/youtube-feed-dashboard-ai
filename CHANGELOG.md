# Changelog

All notable changes to this project are documented in this file.

Version numbers follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Entries use these categories, and versions are ordered newest to oldest:

- `Added` for new features.
- `Changed` for changes in existing functionality.
- `Fixed` for any bug fixes.
- `Removed` for now removed features.
- `Security` in case of vulnerabilities.
- `Deprecated` for soon-to-be removed features.

## [Unreleased]

### Added

- Added opt-in typo-correction suggestions when a plain-text search has no results, using stopword-filtered, theme-scoped vocabulary from the video catalog and available transcripts.
- Added URL query parameter synchronization (`q`, `scope`, `theme`, `regex`) for search state and browser back/forward navigation.
- Added `<media:description>` extraction in `scripts/fetch_feeds.py` for video search and theme tagging.

### Changed

- Upgraded catalog search to token-aware matching and relevance ranking (title/phrase priority), added plain-text input debouncing, paginated large video-card result sets, and batched theme-filtered Pagefind transcript lookups.
- Reused the regex search Web Worker across queries with cached transcript segments and a 5-match-per-video cap, and sanitized Pagefind excerpt rendering without `innerHTML`.
- Replaced the feature cards with a collapsible search help menu.
- Moved the System, Light, and Dark appearance controls to the top-right of the page header.
- Separated the All, Titles, and Transcripts search scopes from the regular-expression toggle, and kept themes as a filter.
- Added loading skeletons and actionable empty states for day browsing and search.

### Fixed

- Fixed missing typo suggestions in Titles scope and empty catalog vocabulary in All/Transcripts empty states, and removed spurious warning banners when transcript vocabulary is unavailable locally.
- Fixed regex summary text in Titles and Transcripts scopes.

## [0.5.0] - 2026-12-03

### Added

- A Regex search scope for available transcript passages, supporting slash-delimited patterns and flags, highlighted matches, and timestamped YouTube links.

## [0.4.0] - 2026-12-03

### Added

- An All search scope for available Book of AI transcripts, with matching excerpts linking to the relevant YouTube timestamp. The Pages build generates a split Pagefind index from the source repository.

## [0.3.0] - 2026-12-01

### Added

- A static Title search scope that searches stored video titles and channel names. The hourly workflow writes `assets/data/search-index.json` for browser-side search.
- Technology theme tagging through editable `_data/themes.yml` rules, with a Theme search scope and theme dropdown.

### Changed

- Moved the America/Los_Angeles timezone notice below the feed update timestamp.
- The dashboard workflow runs automatically when repository changes are pushed to `main`, while data-only commits avoid triggering another run.

### Fixed

- Clearing dashboard search now resets search controls and opens Today instead of preserving the previously selected day.
- Aligned search controls and hid the theme filter in Title mode; removed its redundant visible label.

## [0.2.2] - 2026-12-01

### Changed

- Reduced the System, Light, and Dark appearance buttons to a smaller, compact size.

## [0.2.1] - 2026-11-17

### Changed

- Day buttons sit under the day label and above the date. System, Light, and Dark sit on the top right of that header and scale with the window.

## [0.2.0] - 2026-11-17

### Added

- A Today button between Previous day and Next day. It opens today in America/Los_Angeles, using the same loader as the other day controls. A day file that is not published yet stays an empty day, the same as any other missing day. The button is disabled while today is already open.

### Changed

- Previous day, Today, and Next day stay on one row, including on narrow screens. The date heading sits beside that row on wide screens and above it on narrow screens.

## [0.1.5] - 2026-11-10

### Changed

- The dashboard update workflow runs every hour at minute 30 UTC (`30 * * * *`), instead of four times a day. Manual runs stay available. An overlapping run still waits in the `youtube-dashboard` group instead of cancelling the one that is already fetching or publishing.

## [0.1.4] - 2026-11-10

### Changed

- The channel list is read from the Quarto source `chapters/_07.1-youtube-xml-feeds.qmd` in DavidGeeraerts/AI (the raw GitHub URL), instead of scraping the rendered resources page. The file's markdown links are the list. The older HTML section is still accepted when that is what the URL returns.

## [0.1.3] - 2026-11-10

### Fixed

- YouTube feed fetches try a transient failure up to 5 times, including HTTP 404 and 5xx from the feeds endpoint, with exponential backoff and jitter. One bad response no longer marks that channel as failed for the run.
- A channel that errors (HTTP error, timeout, invalid XML, or an unexpected exception) is logged and skipped. The other channels are still fetched and saved, videos already stored for the failed channel are kept, and the run still publishes the data that succeeded.

## [0.1.2] - 2026-11-10

### Changed

- The Pages build uses this repo's Gemfile (`bundle exec jekyll build`) instead of `actions/jekyll-build-pages`, whose pinned `github-pages` 232 gem warned that it could not satisfy the Gemfile.
- Pages actions are the Node 24 releases: `actions/configure-pages` v6, `actions/upload-pages-artifact` v5 (which uploads with `actions/upload-artifact` v7), and `actions/deploy-pages` v5.

## [0.1.1] - 2026-11-09

### Changed

- Feed updates start from the latest branch tip, and the Jekyll build and Pages deploy use that commit (or the data commit just pushed) instead of the workflow's original SHA.
- `actions/checkout` and `actions/setup-python` now use the Node 24 releases, v7.

### Fixed

- Pushing feed data no longer fails with `fetch first` when `main` moves during a run. The push is rebased onto the latest branch and retried. If a day file conflicts, it is regenerated from the latest stored days plus a fresh fetch.

## [0.1.0] - 2026-11-09

### Added

- Daily dashboard of new YouTube videos from the channels in the Book of AI resources page, section Youtube Channels XML Feeds. The page opens on today in America/Los_Angeles, with yesterday and previous/next navigation over stored days.
- Each video shows a thumbnail, a title that links to YouTube, the channel name, and the publish time.
- Jekyll site using the Minimal Mistakes theme (4.28.1), with Catppuccin Latte for light and Catppuccin Mocha for dark.
- GitHub Actions workflow that fetches the feeds on a schedule and on manual run, commits per-day JSON, builds the site, and deploys it to GitHub Pages.
- Feed parser that reads the channel list at run time, dedupes videos by id, and keeps already stored days when a feed fails or returns nothing.
