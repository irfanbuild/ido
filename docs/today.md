# Today

Home (the first tab). It answers, in this order: is my body ready, what should I do about it, and what did I do. The meaning comes first and the numbers are one glance below. It reads only the on-device cache (see [architecture](architecture.md)); the rules are pure code in `src/today/` (`rules.ts` numbers and verdict, `rings.ts`, `focus.ts`, `hero.ts` and `words.ts`), the screens are `src/screens/today/`, `src/screens/signal/` and `src/screens/day/`. Keep this file in step with the code: every number below is a named constant there.

## What the screen shows, top to bottom

1. **Top bar**: an avatar with the first initial (a person icon without a real name), which is a button, "Profile and settings", that opens the More tab; "iDo" in large bold type, a "Demo" pill in demo mode and a sync button. The button runs the same sync as pull to refresh (`syncRecent`) and shows a spinner while it runs; in demo mode it is off. There is no date. Demo mode adds a row of chips for the three demo days.
2. **Hero**: a sky, edge to edge, for the [time of day](#the-sky-and-the-time-of-day), the greeting, one headline and one short line. Nothing else. The verdict is in the headline, not the sky. A sync that did not finish is reported under the hero.
3a. **Fetching your data** (the first sync's first pass only; `FetchingPanel`, rows in `src/today/fetching.ts`): a card under the hero, "Fetching your data" with "N of 9 days" and a bar. Two rows follow: "Sleep, heart, stress and steps" and "Workouts". A row is waiting (hollow dot), loading (spinner, with its day count), done (tick) or failed ("!" and one short reason: No connection, Signed out, Garmin is limiting requests, Garmin did not answer). The workout list is asked for before the first day, so Workouts finishes first and the days wait behind it, then count up (one request set per day fetches sleep, heart, stress and steps together, which is why they are one row). Under the rows are the newest 5 days as cards, newest first: weekday and date, sleep time, steps, each filling as its day lands and a quiet "…" until then (a dash once the pass has stopped, read out as "not fetched yet"); three to a row on a phone, five in one row from 600 wide. Under them the calm slow line ("This can take a few minutes." after 8 seconds without a new day, then "Still working. Garmin can be slow; keep this open."), starting again with each day. While it runs the rings and tiles that have no data yet say "Loading…" (never "No data"), the hero says "Getting your first days" until there is something to judge, and "Last synced" reads "Syncing…". When the last day is in it becomes "Up to date" for 1.8 seconds and fades, but only if nothing went wrong (a later step that failed says so under the hero instead). A pass that stopped, including one found unfinished when the app starts offline, says "Could not finish fetching" (a polite live region, so it is read out once), keeps what is in, marks each row not done with its reason (the old "The last sync did not finish" line is not shown beside it, and the hero says "Your numbers appear here once the fetch finishes.") and offers Try again, which fetches only the days still owed; the app coming back to the front does the same. The panel is 560 wide at most, centred on a wide window.
3. **Building your history** (the older days; first sync only, see [While history is loading](#while-history-is-loading)): a thin status line, "Fetching your last 90 days… 39 of 90", with a spinner and a bar. It shows while older days are being fetched and is gone when they are all in. If the run stops on an error it gives way to "The last sync did not finish" and returns when the app resumes it.
4. **Three rings**, in the order the day happens: Sleep, Body Battery, Stress. Under them, muted: the data label if the shown day is not today, "Last synced" with its age, and the offline note.
4a. **Install note** (web only, once): "Install iDo for one-tap access" with Install and Not now, between the rings and Today's Focus. It shows after the first sync, only where the browser can install iDo, never in demo mode, and never again after Not now, an answered prompt, an install or opening its how-to card (see [architecture](architecture.md#web)).
5. **Today's Focus**: two or three short ticks in large type (17 on 24), with "See what changed" and an arrow beside them in the same card, past a thin rule. When the width divided by the system font scale is under 360 it sits below them. It opens the signal furthest off its usual (see [Signal detail](#signal-detail)).
6. **Tiles**: the ones the user switched on that have something to show, in the user's order, two to a row on a phone (see [Home tiles](#home-tiles)), then, when a signal tile is waiting for data, one quiet line.

Disconnect and the connection details are on the More tab, not on Home.

The tab bar floats over the bottom: Home, Progress and More (settings, see [architecture](architecture.md)). Screens leave its height plus 16 at the end of the scroll (`src/screens/tabSpace.ts`). On a [wide window](#wide-windows) it is a rail down the left instead. Once Home, Progress or More is scrolled, the status bar gets the page colour behind it (`src/screens/StatusStrip.tsx`).

Home says "usual", never "normal": the user's own band. The tiles call it the "typical range", the detail header "usual" and "Usual range" ([the verdict line](#the-verdict-line)). Text on Home is at least 15 px (only the chart's day labels on the detail screen are smaller).

## While history is loading

The first sync fetches the last 9 days first and the older days behind Today ([sync order](../src/garmin/data/README.md)). Those 9 days are what a verdict and all three rings need, so Today opens ready. Until the rest is in, anything that needs more days than are loaded says "Learning your patterns, ready at N days" instead of an empty or partial answer, and shows itself as soon as N days are in. The rules are `src/today/learning.ts`; days are counted from today backwards, and N is never more than 90. Once the history is in, the ordinary words ("needs about a week of data") apply again.

The 8 and 9 day rows below only happen when the first pass stopped on an error. They are said once, by the hero: a tile with no usual yet for that reason just leaves the status words out. The Streak tile keeps its own line for the longer wait.

| What | N | Where |
|---|---|---|
| A usual for a value from today (sleep, HRV, resting heart rate, steps average) | `BASELINE_READY_DAYS` = 8 | signal detail, and the hero when there is no verdict yet ("Learning your patterns", "Ready at 8 days.") |
| A usual for Body Battery and stress (yesterday's value while today builds) | 9 | signal detail (the tiles leave the status words out) |
| The 4 week chart | `TREND_READY_DAYS` = 29 | signal detail (the 7 day chart shows at once) |
| The 3 month chart | all 90 | signal detail |
| "What it came with" and "What you can influence" | `PATTERN_READY_DAYS` = 30 | signal detail |
| Progress, Month | 30 | Progress ("3 sessions so far, full view at 30 days") |
| Progress, 3 months | 90 | Progress |
| Streak and badges (a partial history would give wrong counts and dates) | all 90 | Streak tile (only once a loaded day has a strength session), Progress badges row, Badges ("3 sessions so far, full view at 90 days") |

The rings keep their own "Learning your usual". While the history fills in, the status line counts every day, and the screens read the cache again every 5 days (`REREAD_EVERY`) and at the end; Home stops re-reading once the days arriving are older than the 90 it reads.

## The sky and the time of day

The sky and the greeting go by the phone's local time, through one helper (`dayPart` in `src/today/hero.ts`), so they always agree. Home reads it on opening, every minute after that and when the app returns to the front (`src/screens/today/useDayPart.ts`). The mountains are the same in all four; dark and light each have their own colours (`sky` in `src/screens/tokens.ts`).

| Part | From | Sky | Greeting |
|---|---|---|---|
| Morning | 05:00 | soft dawn, the light low on the right | "Good morning" |
| Afternoon | 12:00 | clear and bright, the sun high | "Good afternoon" |
| Evening | 17:00 | warm, the light low on the left | "Good evening" |
| Night (until 05:00) | 20:00 | deep blue with stars and a faint moon glow | "Good evening" ("Good night" is a goodbye) |

## Hero words

The greeting goes by the [time of day](#the-sky-and-the-time-of-day). The first name is added only when the Garmin display name is a real name: two or more words made of letters (hyphens and apostrophes allowed), the first of them at least two letters. A handle, an email or an id gives no name.

| Verdict | Headline | Line under it (60 characters at most) |
|---|---|---|
| All clear | "Your body is ready." | "5 of 5 signals are in your usual or better." |
| Mostly steady | "Mostly steady today." | "1 of 5 signals is off your usual." |
| Recovery low | "Take it gently today." | "4 of 5 signals are off your usual." |
| Not enough history | "Not enough history yet" | "iDo needs about a week of data." |

Which signals are off, and what to do, is Today's Focus.

When the shown day is older than yesterday, whatever the verdict, the headline is "Your last numbers are from Mon 30 Nov." and the line is "Sync when you can to see today."

## Rings

| Ring | Number (0 to 100) | Usual range |
|---|---|---|
| Sleep | Garmin sleep score of the shown day | the band method below on the scores of the 14 days before, half-width at least `SCORE_MIN_HALF_WIDTH = 5` |
| Body Battery | Body Battery peak | the Body Battery band below |
| Stress | average stress | the stress band below |

The Sleep ring judges Garmin's sleep score against its own usual band, while the verdict and the Sleep card judge minutes of sleep, so they can differ.

Under each ring, the short form of the tiles' words: "Within typical", or the distance to the nearest edge ("6 below typical", "3 above typical", "20 well below typical"), or "Learning your usual" under a week of data. The arc and the line take the [status](#status) colour, never a colour per metric. Body Battery and Stress are part-day numbers, so they follow the shown day rule below (yesterday's while today is still building). A missing value is a dashed empty ring and "No data". Each ring has one accessible label: name, value, delta, context (for Sleep, how long you slept).

## Today's Focus

Computed by `focus.ts`: at most `MAX_FOCUS_LINES = 3` lines of a few words each. The numbers behind them are on the rings, the tiles and behind "See what changed". Hidden without a verdict, when the newest numbers are older than yesterday, and when only one line would show.

1. The day, from the verdict: all clear "Good day to push."; mostly steady "A normal session is fine."; recovery low "Keep training easy."
2. What to do about the first signal that is off (in the fixed order below): HRV "Leave a little in the tank.", resting heart rate "Favour easy movement.", sleep "Rest when you can.", Body Battery "Pace yourself today.", stress "Take a short, quiet break." With none off: "Your energy is there." (left out without a Body Battery peak).
3. Bedtime: the median time you fell asleep over the 14 days before the shown day, needing at least 7 nights and rounded to 5 minutes: "Aim for bed by 11 pm." ("Keep bed near" when all clear). Without sleep times, the usual sleep length from the sleep band instead: "Aim for 7h 00m of sleep."

## Status

One scheme everywhere: ring arcs and lines, tile status words, sparklines and the signal detail. **Colour follows status, never the metric**, and the words always say the same thing, so nothing rests on colour. The rule is `src/today/status.ts`, the colours `good`, `watch`, `bad` (neutral is `muted`) in `src/screens/tokens.ts`.

The **half-width** is half the width of the signal's [usual band](#the-normal-band).

| Level | When | Colour (light, dark) | Words |
|---|---|---|---|
| good | inside the band, on an edge included, or beyond it in the good direction | green `#0a7350`, `#2ee6a6` | "Within your typical range", "4 ms above your typical range" (ring: "Within typical") |
| watch (a little off) | beyond the edge in the bad direction by one half-width or less | amber `#8a5200`, `#ffb24d` | "3 ms below your typical range" (ring: "3 below typical") |
| bad (well off) | further than one half-width beyond the edge | red `#b3261e`, `#ff8f8f` | "20 ms well below your typical range" (ring: "20 well below typical") |
| neutral | no value, no usual yet, or a number iDo does not score (steps, streak, activity, Training Readiness) | muted | as it is |

"Off" for the verdict is unchanged: watch and bad both count. The Sleep ring applies the rule to the sleep score's band, the Sleep tile and detail to minutes of sleep. `status.test.ts` checks that every status colour is at least 4.5 to 1 (WCAG AA) on the card and the page in both themes.

## The verdict line

Tiles read in this order (`src/today/words.ts`, `verdictText`):

1. The value with its unit or qualifier: "65 bpm", "41 avg yesterday" (Body Battery and stress while today builds).
2. The gap and the range in one line: "5 bpm above your typical range (52–60)", "Within your typical range (42–50)", "6 ms below your typical range (42–50)", "26 min above your typical range (6h 36m–7h 54m)", "1h 35m well below your typical range (6h 36m–7h 54m)" (a sleep gap of an hour or more is in hours and minutes). The well off level says "well below" or "well above", so the two off levels differ without colour. Steps use the average: "6,280 below your 14-day average (8,200)".
3. On detail screens only, one short reason, when there is something to say: "A short night, stress or a hard session often does this.", or "Today's is still building." for a part-day number.

The **detail header** is shorter, because the long line wrapped over two lines at 390 wide. It reads, top to bottom (`shortVerdictText`, `rangeLineText`, `stepsShortText`):

1. The value with its unit or qualifier, as on the tile.
2. The short verdict, in the status colour: "26 min above your usual", "Within your usual", "1h 35m well below your usual", "6 ms well below your usual". Same gap, units and "well" as the tile. Steps: "6,280 below your average".
3. The range on its own line, smaller, in the muted grey: "Usual range 6h 36m–7h 54m", "Usual range 42–50". Steps: "14-day average 8,200".

Then the one short reason, when there is something to say, and the day. A screen reader gets it as one header: title, value, verdict, range, reason, day. The tiles keep their one long line.

The colour is the [status](#status) of the verdict line. The rings are too narrow for it and keep their short words.

## Home tiles

The user chooses which tiles show and their order under More, Home tiles (route `/today-cards`, `src/screens/todayCards/`): a switch and up and down buttons per tile, and Reset to defaults. A change shows on Home at once. The list is kept in prefs (`src/prefs/todayCards.ts`, under the name and keys of the earlier cards, so saved settings still load); demo mode keeps it in memory only.

| Key | Tile | Default | Value | Words | Tap opens |
|---|---|---|---|---|---|
| `activity` | My Day | on | time of the shown day's activities (their count without a duration) | the newest one's type (never its free-text name), "and 1 more" | `/day`, the day's activities |
| `streak` | Streak | on | weeks of streak (no number at 0), 3 dots for this week's sessions | the [nearest badge](#the-streak-line), else the card line | Badges |
| `hrv` | HRV status | on | last night, ms | [verdict line](#the-verdict-line) | signal detail |
| `rhr` | Resting heart rate | on | bpm | [verdict line](#the-verdict-line) | signal detail |
| `steps` | Steps | on | count | against the 14-day average | signal detail |
| `readiness` | Training Readiness | on | Garmin's score | Garmin's level | signal detail, read only |
| `sleep` | Sleep | off | duration | [verdict line](#the-verdict-line) | signal detail |
| `charge` | Body Battery | off | peak | [verdict line](#the-verdict-line) | signal detail |
| `stress` | Stress | off | average | [verdict line](#the-verdict-line) | signal detail |

Sleep, Body Battery and Stress start off because the rings already say them. The defaults are in the table's order. When the stored list is read, unknown keys are dropped, a duplicate is ignored and a key it does not have is added at the end, switched off. A list saved before the tiles that is still exactly the old default (same order and switches) becomes this table, once; any other saved list keeps its switches and order. Lists saved since carry a marker, so choosing the old layout again sticks. The hero, the rings and Today's Focus are not tiles, and the verdict scores all five signals whatever is shown.

The tile model is pure (`src/today/tiles.ts`); `src/screens/today/TileGrid.tsx` draws it. Each tile has a line icon in one style (calendar, flame, heart with a pulse for HRV, heart, footprints, dial for readiness, moon, bolt, wave for stress), a title, one large value, the status words and, for a signal, steps and readiness, a sparkline.

### The Streak line

`src/streaks/near.ts`. Only badges a number of sessions can finish are counted, and only when `NEAR_SESSIONS = 3` or fewer are left: "1 session from Ten sessions", "2 sessions from Fifty sessions", and Steady when this week decides it (7 completed weeks behind, at least 6 of them hit): "1 session from Steady" while this week can still reach 3, or "Steady is yours when this week ends." once it has. The closest wins. With none near, the tile says the card line.

**Sparkline.** The 7 days (`SPARK_DAYS`) ending on the tile's day, as a line with dots in the status colour, today's point (the last one) larger and outlined. A day without data is a gap. A signal's usual band of the shown day is drawn faintly behind, so today's point reads inside or outside at a glance. Steps and readiness have no band.

**Hidden tiles.** A tile with nothing to show is not drawn: no "No data". My Day needs an activity that day, Streak a strength session, the rest a value from Garmin for their day. When a switched-on tile of a scored signal (HRV, resting heart rate, and Sleep, Body Battery or Stress when on) has no data, one line under the grid says "Some tiles appear when Garmin has the data. Settings lists them all.", opens Home tiles and has a Dismiss button; once dismissed it never shows again (pref `tilesNoteDismissed`). A day with no activity, no strength session or a watch without Training Readiness says nothing. Switched-off tiles are simply not shown; with all of them off the line says where to choose.

**Accessibility.** One label per tile: title, value and unit, status words, the week in a phrase, and for a part-day number "yesterday" after the value and that today's is still building. The phrase compares the later half of the week's days with data against the earlier half (`trendText`): "steady this week" when they differ by less than the signal's minimum half-width (1,000 for steps, 5 for readiness), else "rising" or "falling"; none under 3 days. A tile that opens something is a button, hint "Shows detail".

**Connected with a Personal API key** there is no Training Readiness and no strength set. The Training Readiness tile is not drawn, and Home tiles shows its row with "Needs Garmin sign-in" and its switch off and disabled; the saved choice is kept. A strength activity with no sets known says nothing about sets (not "0 sets").

## Wide windows

From `WIDE_WIDTH` = 900 (`src/screens/layout.ts`, web and tablet): the tabs are a rail down the left, Home's content stops at 1100, and a tap on a ring, a tile or "See what changed" opens the detail in a pane on the right (320 to 440 wide) with Close, instead of navigating. Columns go by the room left for the grid, the window less the rail and the open pane: three from 804, four from 1184 (so 900 and 1280 with the pane closed), else two. The pane holds the same signal detail, day and Badges screens. Narrowing the window under 900 forgets the selection. On the web Escape closes the pane, and closing returns the focus to what opened it. A phone keeps navigation.

## The shown day

"Today" is the phone's local date (`localDateOf`), not the UTC date, so it changes at local midnight. It is today if the cache has HRV and sleep for it, otherwise the latest earlier day that does. The label says which: no label for today, "Yesterday's data", or "Data from Sat 28 Nov". The My Day tile and its activity list follow the shown day.

Average stress and the Body Battery peak are part-day numbers while the day is still running. So when the shown day is today, those two use the last complete day (yesterday): the ring and tile say so to a screen reader, and the signal detail says "yesterday" after the value and "Today's is still building."

## Signal detail

The screen behind a ring or tile: route `/signal/<key>`, keys `sleep`, `charge` (Body Battery), `stress`, `hrv`, `rhr` (resting heart rate), `steps` and `readiness` (Training Readiness). An unknown key goes Home. The words come from `detail.ts`, the patterns from `associations.ts`, the periods and the chart's maths from `period.ts`. It reads the 90 days of the longest period (`HISTORY_DAYS`) and the 14 before them, so the first of them have a usual too when the cache holds it.

"See what changed" opens the off signal that is furthest beyond its band edge, counted in minimum half-widths so that milliseconds and points compare; with nothing off, HRV.

Top to bottom: Back (Close in the pane) with the tile's icon and name; the **header** (value, short verdict and grey range, see [the verdict line](#the-verdict-line), then the reason and the date of the day shown); the **period tabs**; the **chart card**; **What changed**; **What it came with**; **What you can influence**.

**The picked day.** The header, "What changed" and "What it came with" are about one day: the latest one (the same value and words as Home, so Body Battery and stress are yesterday's while today is building) until another is picked on the chart. The chart always ends on the latest day.

- A tap picks the day under it, a sideways drag moves through the days. A vertical drag still scrolls.
- A tap on the day already picked opens the [day view](#day-view) for it.
- A day without data cannot be picked: the closest one with data is (the later of two as close).
- Screen readers: the chart is adjustable (up and down step a day, a double tap opens it). Web: left and right step, Enter opens.
- A shorter period that does not hold the picked day goes back to the latest one.

**Periods.** Week (7 days, the default), 4 Weeks (28) and 3 Months (90), with Day beside them as a link rather than a tab: it opens the day view for the picked day, on a tap only. A swipe left goes to the next period and right to the one before (`SWIPE_MIN = 60` points, mostly sideways); the arrows over the chart, "Previous period" and "Next period", do the same.

**The chart.** The usual **moves day by day**: each day's band comes from the 14 days before that day ([the normal band](#the-normal-band)), drawn muted, and a day with fewer than 7 of them has none. Each point, and the line arriving at it, takes that day's [status](#status) colour. The picked day has a guide line and a larger point. A day without data breaks the line. Steps have no band: their 14-day average moves as a dashed line. Under the chart, the period's average and how it sits against the usual of the latest day ("7-day average 45 ms", "3 ms below your typical range (48–52)"; steps against the latest 14-day average, without a running today).

The chart's accessibility label says the lowest, highest and latest values and how many days were under or above their own usual; up to 4 weeks it also reads each day.

**What changed.** What the header does not say, and no section when there is nothing. Sleep: that day's sleep score against its own typical range and when you fell asleep and woke. HRV: Garmin's 7-day status of that day. Steps: the goal. About a day other than the latest, nothing says "last night".

**What it came with.** An association in the user's own history, never a cause. First, what the picked day itself came after, from the factors below ("Tue 1 Dec came after a higher stress day and a strength session."; a late bedtime and a short night are one). Then the patterns of the `ASSOCIATION_DAYS = 28` days ending on the picked day (steps stop at yesterday while today is running). Each day falls in or out of a group:

| Factor | A day is in the group when | Words |
|---|---|---|
| Late bedtime | the night ending that day began more than `LATE_BED_MINUTES = 20` after the median bedtime of the 28 nights | "a bedtime past 11:20 pm" |
| Short night | that night was more than `SHORT_SLEEP_MINUTES = 20` under the median sleep | "a night under 6h 55m" |
| High stress | the day before averaged more than `HIGH_STRESS_POINTS = 3` above the median stress | "a higher stress day" |
| Strength | there was a strength session the day before | "a strength session" |
| Steps | the day before had more than the median plus `EXTRA_STEPS = 1000`, rounded to 100 | "more than 9,200 steps" |

The stress and steps medians leave out a running today, as its numbers are part ones. A factor is reported only when both groups have at least `MIN_GROUP_DAYS = 4` days and the two averages differ by at least the signal's minimum half-width (`STEPS_MIN_DIFFERENCE = 1000` for steps). Sleep is not compared with short nights, stress not with high stress, steps not with steps. A late bedtime and a short night are mostly the same night, so only the stronger is said. The `MAX_ASSOCIATIONS = 2` largest differences are shown, worded from the split, factor first: "Days after a bedtime past 11:20 pm came with lower HRV.", "Days after a strength session came with a higher Body Battery.", "Days after more than 9,200 steps came with shorter nights." With none: "Nothing stands out in your last 4 weeks." (for an earlier day, "in the 4 weeks up to" it).

**What you can influence.** One line, from the first association that has something to try (a late night or short night, a stressful day or a strength session or big day that came with the worse side; a strength session or more steps that came with the better side), else nothing. Steps gets no line from strength sessions or high stress, as easing off would push towards fewer steps. The bedtime it names is the one Today's Focus uses, or the late limit (rounded down to 5 minutes) when that is earlier, so it is never later than the time the pattern calls late (and then it is not called your usual).

**Training Readiness** is read only: Garmin's score and level per day, no band, no associations.

## Day view

Route `/day`, with `?date=YYYY-MM-DD` for a day picked on a chart (anything else is ignored), else the day Home shows (the My Day tile). One row per day is all the cache holds, so it is a list, not a curve: each number Garmin has for the day, with its words against the usual of that day (`day.ts`), the night's times, and the activities. A missing number has no row. Body Battery, stress and steps of today say "Today's is still building." and are not judged. The arrows, "Previous day" and "Next day", or a swipe, move one day, up to today. In the wide layout it opens inside the pane, and Back returns to the chart with the pick kept.

## The normal band

For each signal, the **baseline** is the 14 days before the day the card shows, counting only days that have a value for that signal. Fewer than 7 such days: the signal has no baseline and is left out (its card says it needs about a week).

The **normal band** is the baseline mean plus or minus `BAND_SD = 1.5` sample standard deviations (divide by n minus 1). A very steady fortnight would make the band almost nothing, so the half-width never goes below `MIN_HALF_WIDTH`:

| Signal | Unit | Minimum half-width | Off when |
|---|---|---|---|
| HRV (last night average) | ms | 2 | below the band |
| Resting heart rate | bpm | 2 | above the band |
| Sleep duration | minutes | 20 | below the band |
| Body Battery peak | points | 5 | below the band |
| Average stress | points | 3 | above the band |

Both edges are then rounded to the unit shown (whole numbers, whole minutes of sleep, as is the sleep value itself), and everything is judged from those rounded edges, the sleep score's band and the period average included, so a number never disagrees with the range beside it.

A signal is **off** only when it is beyond the band edge in its bad direction. A value exactly on the edge is in. A move in the good direction (more HRV, less stress) is never off; the card just says "above normal". The delta in words is the distance to the nearest edge, and "In your normal" inside the band.

## The verdict

The headlines in this table are the verdict in `rules.ts` (which calls the band "normal"); Home words them as under Hero words above. Count the scored signals that have both a value and a baseline; call that number `scored`, and the off ones `off`.

| Case | Headline |
|---|---|
| `scored` under 3 (`MIN_SCORED_SIGNALS`) | "Not enough history yet", no verdict |
| 0 off | "All clear. Everything is in your normal." |
| 1 off | "Mostly steady. HRV is off your normal." (resting heart rate, sleep, Body Battery, stress likewise) |
| 2 off | "Mostly steady. HRV and sleep are off your normal." |
| 3 or more off (`RECOVERY_LOW_OFF`) | "Recovery low. Keep tomorrow light." |

Signals are named in a fixed order: HRV, resting heart rate, sleep, Body Battery, stress. The line under the headline counts the signals in range; for recovery low it names the off ones and suggests easy movement and an early night. Bad news is context and a next step, never an alarm.

## Why this band

With a 14 day baseline, a new day drawn from the same spread falls below the mean minus 1.5 SD about 8.6 percent of the time (a t distribution with 13 degrees of freedom at 1.5 divided by the square root of 1 + 1/14). With five independent signals:

- all clear: 0.914^5 = 64 percent
- mostly steady (1 or 2 off): 36 percent
- recovery low (3 or more off): 0.5 percent

With only 7 baseline days the off rate is about 10.5 percent: all clear 57 percent, mostly steady 42 percent, recovery low 1 percent.

The first rule tried (outside the 25th to 75th percentile) made each signal off on about 25 percent of days, so all clear was only 0.75^5 = 24 percent and mostly steady 66 percent: a screen that almost always flags something is noise.

Real signals are correlated (a bad night moves HRV, resting heart rate, stress and Body Battery together), which raises both the all clear and the recovery low share compared with these figures. The synthetic year test (`src/today/__tests__/year.test.ts`, seeded, five independent normal signals with a spread of at least 3 times the minimum half-width) gives 66.3 percent all clear, 33.2 percent mostly steady and 0.5 percent recovery low, close to the arithmetic. The live mix on real data measures the correlation (below).

## Demo mode

`pnpm start:demo` (`EXPO_PUBLIC_DEMO=1`) shows three selectable demo days with chips under the top bar: Recovery low (HRV 36, resting heart rate 65, Body Battery 45, stress 41 off, sleep fine, as in the design mock), Mostly steady (HRV off) and All clear. The demo baseline is made up so that `rules.ts` computes an HRV normal of 42 to 50 for it (a 14 day cycle with a sample SD of 2.63 ms around 46). On real data the band is whatever the rule computes; 42 to 50 is Garmin's own baseline in the mock, not iDo's. `EXPO_PUBLIC_DEMO_CLEAN=1`, together with `EXPO_PUBLIC_DEMO=1` at build time, hides the "Demo" label in the headers (Home, the detail screens, a lift, Badges) for marketing captures, and nothing else: the day chips stay and the data is the same. It does nothing without `EXPO_PUBLIC_DEMO=1`. `pnpm demo:check` renders Home for each demo day and asserts the headline, rings, focus and tile text, and which tiles are not there. The demo nights have made-up sleep times and the demo strength sessions are named after their weekday. A demo day with low HRV also reads a higher resting heart rate and stress, and started with a later bedtime, so the detail screens have patterns to show.

## Live check

From a laptop with stored tokens (`pnpm garmin:live-check` signs in once):

```
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning scripts/garmin-live-today.ts --as-of 2026-12-02
```

It syncs the 104 days ending on that date (90 shown days and 14 for the first baseline) into `~/.ido-dev/cache.db`, runs the rules for each of the 90 days with that day as the clock, prints one line per day (verdict and which signals are off), then the mix as counts and percentages and how many days each signal was off. If all clear is not the most common verdict on real data, that is a finding to report with those per-signal counts, not a reason to change the constants without a ticket.

## Look

Dark and light, following the phone (`useTheme()` in `src/screens/theme.ts`; tokens in `src/screens/tokens.ts`). `EXPO_PUBLIC_THEME=dark|light` forces one. Text on every background is at least 4.5 to 1 in both palettes, the hero words over the washed sky included: `src/screens/today/palette.ts` lists the pairs (the status colours among them) and `palette.test.ts` computes the WCAG contrast. Rings are stroke 7 with round caps and a soft glow, all `react-native-svg`. Text follows the system font size; the numbers inside the rings stop growing at 1.4 times so they stay inside.

## Fields the cache gained

Home reads the activity name; the Sleep detail the sleep start and end times. Training Readiness shows on its tile when Garmin has it.
