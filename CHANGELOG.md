# Changelog

What changed in each version of LET (Life Events Tracker), newest first.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.2.0] - 2026-12-17

### Added

- An Insights screen, built on new statistics and prediction code.
- A 44-colour picker for events; the colour grid fills the full width.
- Swipe the week strip to change week.
- Clear an answer by tapping it again; numbers and text start blank.

### Changed

- New look: every screen, dialog and shared part redesigned with Material 3 Expressive colours.
- A new home screen with answer rows, a week strip that shows how much is answered, and an empty state with actions.
- Friendlier charts.
- Dark mode is remembered between launches.
- "Not answered" is never counted as "No": only real answers are saved, and Forecast only counts answered days.
- The About screen shows the real version number.
- Same signing key as 1.1.0, so it installs over it and keeps your data.

### Fixed

- Crashes when opening a screen directly.
- Database errors on the web at start.
- Android tap styles, insight start lines, status text wrapping and range wording.

## [1.1.0] - 2026-11-17

### Added

- Forecast: guesses what is likely in the next 14 days from your own history, with a % chance for each event and why (for example "Happened on 8 of the last 10 Mondays").
- "Past vs predicted" puts the last 14 days next to the next 14.
- Docs: a support section in the README.

### Changed

- Signed with a new key, so it can't install over 1.0.0: export your data, uninstall 1.0.0, install 1.1.0, then import.
- Docs: README rewritten in plain English, with a new share and support footer.

### Fixed

- Docs: the contact email in the README pointed nowhere.

## [1.0.0] - 2025-11-29

### Added

- First version: track any life event day by day as Yes/No, a number or text, in a week view with a date picker to jump to any week.
- Add, edit, delete, reorder (drag and drop) and colour events, with swipe gestures.
- A dashboard with charts of all events and the patterns found between them, with time range tabs.
- Export and import all your data for backup and restore.
- Sample data to try the app, and Reset All Data.
- Dark and light themes that follow the system, with a manual switch.
- An onboarding screen and an About dialog.
- Builds for Android (APK and AAB), iOS and the web.
