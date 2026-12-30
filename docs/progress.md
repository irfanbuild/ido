# Progress

The Progress tab answers one question, "am I getting stronger", from the user's own cached strength logs. The goal is fixed to "Build strength" (no selector). No score, no model: only arithmetic the user can check against Garmin Connect. The rules live in `src/strength/` (pure TypeScript, clock injected, unit tested); the screen is `src/screens/progress/ProgressScreen.tsx`. Both read the cache through the session (`session.strengthSessions(range)`), never Garmin. The screen takes its colours from the shared dark and light theme (`src/screens/theme.ts`); its layout is described under Progress screen below.

## Ranges

The toggle offers Month (the last 30 local dates) and 3 months (the last 90), both ending today. Today is the phone's local date (`localDateOf`), here and for the streak and badges. Sessions are placed by the activity's own local start time (the sync stores it), never by the phone's time zone.

## Volume

- A **working set** is a set of type `ACTIVE` as stored by the sync. `REST` sets are ignored. There is no warm-up rule: Garmin's set types carry none, as far as known.
- Volume of a set is weight in kg times reps. A bodyweight set (null weight) counts reps and adds 0. A set with null reps adds 0 and is counted in "sets with missing reps".
- A **week** runs Monday to Sunday. Weekly volume is shown in tonnes to one decimal. The chart has one bar per week the range touches, empty weeks included (0.0). A **full week** is one whose Monday and Sunday are both inside the range; the first and last weeks are usually part weeks and are drawn lighter and labelled "(part week)" in the chart's text summary.
- The chart's text summary is its accessibility label: "Weekly volume in tonnes: <Monday> <t>, ...".

## Headline

From the first and the last full week with a session in the range, ratio = last / first:

| Ratio | Headline |
|-------|----------|
| 2.0 or more | "Your weekly volume has doubled." |
| 1.1 or more and under 2.0 | "Your weekly volume is up N%." |
| over 0.9 and under 1.1 | "Your weekly volume has held steady." |
| 0.9 or less | "Your weekly volume is down N%." |

N is rounded to a whole percent. Only full weeks with at least one session are compared, and counted towards the 3; a week without one is no data, not zero. Fewer than 3 of them, or a first one with 0 volume: "Not enough data" (shown as a note, the list of lifts still shows). With no strength sessions in the range the screen shows "Log a strength workout on your watch, sync, and your progress shows here". The session count is the number of strength sessions in the range.

## Lifts

A lift is an exercise key (category plus name) with a working set with a weight above 0 in the range. With one such session it shows that weight and "Not enough data"; from 2 it has a trend. A PR needs 3 sessions of the lift, so the card, the session table and the First PR badge agree; the insight needs a run of 4. Per session the number is the best working-set weight. The card shows the first and the latest session's number in the range and one trend that judges those same two numbers, checked in this order:

1. **PR · +N%**: the latest is above every earlier session of the lift, in the range or before it, and is at least the lift's third session in the cache.
2. **Up N%** or **Down N%**: by the whole percent of latest against first.
3. **Steady · 0%**: that percent rounds to 0.

Up and PR are drawn in the good status colour, Down and Steady in the neutral one (`statusColor`, as on Home): a trend is not a health verdict. A dip in the last sessions that leaves the latest above the first is not Down; the lift screen says "Last session down".

## Insight

For the lift that has stayed at one weight for the most trailing sessions, at least 4 (ties go to the most recent session), one observation: "<Lift> has stayed at <W> kg for <N> sessions." No advice. None when no lift has a run of 4.

## Progress screen

The design is the 26-12 Progress handover. Presentation only: trends and the insight are the rules' own words. Top to bottom:

- **Top row** (`src/screens/AppHeader.tsx`, phone only): avatar (to More), iDo, the demo chip and sync, as on Home.
- **Header**: "Progress" and "Build strength", the headline, the session count, then Month or 3 months (opens on 3 months). The choice is shared with the lift screen (`useRange.ts`) and lasts while the app runs. The screen reads all cached strength sessions once and `summarize` keeps the range's, so switching reads nothing.
- **Weekly volume** (`VolumeChart.tsx`): the last and first full week in tonnes (when there is a headline), rounded bars on a tonnes axis, part weeks faded, outlined and hatched with a "Part week · not in comparison" legend, the latest full week solid, "No data" on a week without a session when there is room.
- **Insight**, only when there is one.
- **Streak link**: the streak in weeks and badges earned (`src/streaks/`, all history), opens Badges. It shows in the empty state too.
- **Your lifts** (`LiftCard.tsx`): name, first to latest best weight, the trend and a line through every session's best weight. The whole card is a button that opens the lift. Then the "Unlabelled" row. With no lift yet: "A lift shows here once you log a weight for it in this range."

With fewer than 3 full weeks (or nothing lifted in the first) a card says "Not enough data" and what a headline needs, above the chart. With no strength sessions in the range a designed card carries the empty text. While the cache is being read the screen says "Loading…", and "The saved numbers could not be read." if that fails.

On a wide window (`src/screens/layout.ts`, 900 and up) the tabs are the rail, lifts sit two to a row when the list has 580 to spare, and a lift opens in a pane on the right (`usePane`, as on Home) with the card marked selected; Close or Escape shuts it.

**Connected with a Personal API key** there are no strength sets. Progress keeps the session count, the streak and badges, and shows "Strength sets need Garmin sign-in" in place of the headline, weekly volume, insight and lifts. Volume doubled and First PR say "Needs Garmin sign-in" unless already earned; the session badges and Steady count as usual.

## Lift screen

`app/lift/[name].tsx` on a phone (`name` is the exercise key with `~` for `/`), or the pane on a wide window (`src/screens/lift/`). It reads the cache only:

- The period control, the same choice as Progress.
- The latest top set, the card's trend ("Not enough data" with one session in the range), "Started at W kg", and "Last session down" when the last session is under the one before.
- **Top set weight**: each session's best working-set weight by date, PR sessions ringed, the latest of them labelled. There is no usual range: no baseline exists for a lift, so no band is drawn and it says "No usual range yet".
- **Sessions**, newest first: date, PR mark, top set weight × reps (the most reps done at that weight), volume of the lift's working sets and their count. Session volume counts working sets only, as weekly volume does, and a set with no reps adds nothing. Missing reps read "Reps: No data", and a volume with no reps at all "No data", never blank or 0. A session is marked PR when it is above every earlier session of the lift in the cache and is at least the lift's third; the first two never are. Tapping a row, or the chart near a point, marks that session on both.

While the first sync has not loaded the whole range it says what is in, as Progress does.

## Names and unlabelled sets

`src/strength/names.ts` maps exercise keys to short display names. A key not in the table falls back to the exercise name in title case, and the live script lists every fallback key (any labelled working-set key not in the table, including keys with few sessions or no weight) and counts them, so the table can grow. Sets Garmin did not label (no key, or an `UNKNOWN` category) count towards weekly volume and appear as one "Unlabelled" row with their set count and tonnes, never as a lift with a status.

## Demo data

Demo mode (`src/demo/data.ts`) has 12 weeks of made-up sessions: more sets as the weeks go (volume climbs), one lift that stalls (the overhead press), one that dips at the end (the barbell row, Up 25% over 3 months and Steady over the month), and lifts that PR. The Friday session is missed 4, 8 and 10 weeks back, so volume climbs without doubling (the headline reads "up N%") and the badges are not all earned. `pnpm demo:check` renders Progress and asserts the headline, the chart summary, each trend and the insight, and opens a lift.

## Live check

`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning scripts/garmin-live-strength.ts --from YYYY-MM-DD --to YYYY-MM-DD [--session YYYY-MM-DD]` signs in from the stored tokens, syncs the range through `syncRange` into a temporary in-memory cache, and prints the weekly volumes (full or part), the per lift table, the fallback keys, the working sets with missing reps and, with `--session`, each working set of that day's session with its volume and the session total. The range is required, so a rerun later gives the same numbers.

## Streaks and badges

Rules only, in `src/streaks/` (pure TypeScript, over the cached strength sessions, reusing the week and volume helpers in `src/strength/`). Two screens show them, described under Screens below. Nothing is stored: every value is derived from the cache on each call, with no migration. The date "today" is passed in (a local calendar date, read from the caller's clock); sessions after it are ignored.

The Home tile adds one line about the nearest badge (`near.ts`, rules in [today.md](today.md#the-streak-line)).

### Weeks and the streak

- A **week** runs Monday to Sunday by the activity's own local start time (Sunday 23:30 and Monday 00:10 are different weeks). `WEEKLY_TARGET = 3` sessions, a named constant, not settable.
- A week **hits** when its sessions reach the target. A session is any cached strength session, however long.
- The **streak** is the number of consecutive hitting weeks ending at the last completed week, plus the current week if it already hit. The week in progress never breaks the streak. Weeks before the first cached session are not counted, so a streak is never longer than the cache.

### The card line

One calm line for the day, text only. In order:

1. Current week has hit: "Streak safe this week."
2. No streak before this week (the last completed week missed, or no history): "Start a streak: 3 sessions in a week."
3. Sessions still needed and reachable: "<n> of 3 this week. <d> days left, <k> to go." `<n>` is this week's sessions, `<d>` the days left counting today (Sunday is 1, written "1 day left"), `<k>` sessions still needed. Reachable means `k` is at most `d` (at most one session a day).
4. Otherwise: "This week can't reach 3 now. Your streak resets Monday; the next one starts then."

### Badges

A badge unlocks on the first window that qualifies, scanning all cached history up to today. The date is that window's last day. Once earned it stays earned, even after the window moves on and the streak is gone. Not earned shows a fraction.

| Badge | Earned when | Date | Fraction while not earned |
|-------|-------------|------|---------------------------|
| Ten sessions | 10 sessions | the 10th session's date | `n / 10 sessions` |
| Fifty sessions | 50 sessions | the 50th session's date | `n / 50 sessions` |
| Steady | 7 or more hits in 8 consecutive completed weeks, counted from the first session's week | Sunday of the window's last week | `n / 7 weeks`, the best hit count in any window so far |
| Volume doubled | the headline rule of the Volume section ("has doubled": last full week at least 2 times the first full week, at least 3 full weeks), over all history from the first session, checked at the end of each week | that Sunday | `r× / 2× first week`, the ratio now (0 until 3 full weeks) |
| First PR | a lift gets the PR trend (see Lifts, at least its third session) on a session | that session's date | `0 / 1 PR` |

### Screens

- **Streak tile** (Home, after My Day; `src/today/tiles.ts`, drawn by `src/screens/today/TileGrid.tsx`): on by default, switched under More, Home tiles; shown once the cache has any strength session. The streak in weeks (the number is hidden at 0), this week's sessions as 3 dots and the card line above, verbatim. Tap opens Badges.
- **Badges** (`app/badges.tsx`, `src/screens/badges/`): reached from the Streak tile and from the streak link on Progress. "N of 5 earned", then the five badges, each with its own line drawing: earned ones in the good colour with "Earned", a tick and the date; the others with their count, the percent (rounded, at most 99% until earned) and a bar filled exactly that far. Each card is a button that opens the badge. Under them the last 8 weeks as tiles by their Monday: Met, Not met, "In progress" for this week until it is met, and "No data" before the first cached session, which is not held against you. With no strength sessions it shows the five at zero and one calm line.
- **Badge** (`app/badge/[key].tsx`, `BadgeScreen.tsx`, words from `src/streaks/project.ts`): the rule in plain words; when earned, the date and the session that earned it (the 10th or 50th, the session with the first PR, or for Steady and Volume doubled the last session up to that Sunday); otherwise a ring whose arc is exactly the fraction (flat ends), the fraction, and when the user is on track to earn it. The recent pace is sessions a week over the last 28 days (since the first session when that is more recent); with none it says "Not enough recent sessions to project." Ten and Fifty: the sessions left at that pace. Steady: under 3 a week it says it is not on track, otherwise the first Sunday that gives 7 in 8 if every week from this one reaches 3. Volume doubled: the rise in mean weekly volume from the 4 full weeks before to the last 4 (needs 8 full weeks with workouts; empty weeks are skipped, no date if it has not risen, "more than a year away" past 52 weeks). First PR: no date, a PR can come any session.

Both read all cached strength history (`session.strengthSessions`), not only the range a tab shows. In demo mode the streak is live (3 weeks, 4 from Friday), Ten sessions and First PR are earned and the other three are in progress.

## Streaks live check

`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning scripts/garmin-live-streaks.ts --as-of YYYY-MM-DD [--from YYYY-MM-DD]` signs in from the stored tokens, syncs `--from` (default 2026-09-04) to `--as-of` into a temporary in-memory cache and prints the streak, each of the last 8 weeks (Monday and session count), the card line, the sessions to date and each badge with its unlock date or fraction. Badges and the streak only see history from `--from`. The expected values are what this script prints on the owner's data, checked against Garmin Connect by counting sessions per week.

## Activity name

`Activity` now carries a nullable `name` (the workout's own name). Progress does not read it: lifts are still grouped by `exerciseKey` and sessions by type, so the strength fixtures set `name` to null and nothing here changes.

Once scrolled, the screen puts the page colour behind the status bar (`src/screens/StatusStrip.tsx`, shared with Home and More).

## While history is loading

During the first sync, older days arrive after Today opens. A range that reaches past the loaded days (Month 30, 3 months 90) says what is in, "3 sessions so far, full view at 90 days", in place of the headline, chart and lifts. Badges says the same. The badges row on Progress says "Streak and badges at 90 days" and the Streak tile on Home says "Learning your patterns, ready at 90 days"; the Streak tile only shows once a loaded day has a strength session. These wait for all 90 days, because a streak or a badge date counted over part of the history would be wrong. See [today.md](today.md#while-history-is-loading).
