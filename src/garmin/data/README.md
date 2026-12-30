# Garmin data and the local cache (`src/garmin/data`, `src/cache`)

Every screen reads from a local cache, never from Garmin. `createGarminData({ authedFetch, displayName, cache })` fetches activities, strength sets and daily summaries once, stores them, and afterwards fetches only what is new. All traffic goes through `authedFetch` from `src/garmin/auth` (three allowed hosts, tokens refreshed there). Raw Garmin data stays on the device.

## Endpoints used (all on `connectapi.garmin.com`)

| Data | Path | Calls |
|------|------|-------|
| Activities | `/activitylist-service/activities/search/activities?startDate&endDate&start&limit=100` | 1 per 100 activities per sync |
| Strength sets | `/activity-service/activity/{id}/exerciseSets` | 1 per strength session |
| Day summary | `/usersummary-service/usersummary/daily/{displayName}?calendarDate=` | 1 per day |
| Sleep | `/sleep-service/sleep/dailySleepData?nonSleepBufferMinutes=60&date=` | 1 per day |
| HRV | `/hrv-service/hrv/{date}` | 1 per day |
| Training Readiness | `/metrics-service/metrics/trainingreadiness/{date}` | 1 per day |

A 204 or 404 means Garmin has nothing for that call: every field it would fill is null.

## Personal API source

The sync takes its data from a `Fetchers` (`fetchers.ts`: activities, strength sets, a reader per day of a range). `garminFetchers` is the table above. With a Personal API key the session passes `personalFetchers` (`personal/`), all on `personal.connectapi.garmin.com`:

| Data | Path | Calls |
|------|------|-------|
| Activities | `/activitylist-service/activities/search/activities?startDate&endDate&start&limit=99` | 1 per 99 activities per sync |
| Steps, goal, resting heart rate, stress, Body Battery | `/usersummary-service/v2/dailysummaries?startDate&endDate` | 1 per 28 days |
| Sleep | `/sleep-service/sleep/dailySleepSummariesByDate?startDate&endDate` | 1 per 28 days |
| HRV | `/hrv-service/hrv/daily/{from}/{to}` | 1 per 28 days |

| Cache field | Personal API field |
|-------------|--------------------|
| `steps`, `stepGoal` | `data[].movement.steps.value`, `.goal` |
| `restingHeartRate` | `data[].heartRate.restingValue` |
| `avgStress` | `data[].stress.avgLevel` |
| `bodyBatteryHigh`, `bodyBatteryLow` | `data[].bodyBattery.maxValue`, `.minValue` |
| `sleepSeconds`, `sleepScore` | `sleepTimeSeconds`, `sleepScores.overall.value` |
| `sleepStartUtc`, `sleepEndUtc`, `sleepStartLocal`, `sleepEndLocal` | `sleepStartTimestampGMT`, `sleepEndTimestampGMT`, `sleepStartTimestampLocal`, `sleepEndTimestampLocal`, epoch milliseconds or a date-time string |
| `hrvLastNightAvg`, `hrvStatus` | `hrvSummaries[].lastNightAvg`, `.status` |
| activity fields | as above |
| `trainingReadiness`, `trainingReadinessLevel`, strength sets | not in this API: null, and no sets are stored |

A day already in the cache keeps its Training Readiness (`Fetchers.absent`), so switching from the Garmin sign-in does not blank it. Days are matched by `calendarDate`; when a day comes from more than one `source`, the `garmin` one is used. A negative number counts as not measured, and a day with `includesWellnessData: false` gives no wellness values. These shapes come from Garmin's Swagger ("Garmin Connect Personal API" 1.0.0); the fixtures in `personal/__fixtures__` are made up from it and **no real reply has been seen yet**. The sleep score's `overall` key and the sleep time format are the least certain.

## Field mapping and units

Mappers (`mappers.ts`) are pure functions over raw JSON. A field that is missing, null or the wrong type becomes `null`, never zero and never a crash. Fixtures in `__fixtures__/raw.ts` are made up.

| Cache field | Garmin field | Unit |
|-------------|--------------|------|
| activity `id`, `name`, `type`, `durationSeconds`, `calories`, `avgHeartRate` | `activityId`, `activityName`, `activityType.typeKey`, `duration`, `calories`, `averageHR` | name as text (the workout's own, "Upper body A"), seconds, kcal, bpm |
| `startUtc`, `startLocal` | `startTimeGMT`, `startTimeLocal` | ISO 8601 (`...Z` for UTC, no zone for local) |
| set `exerciseKey` | `exercises[0].category` + `/` + `exercises[0].name` | `BENCH_PRESS/DUMBBELL_BENCH_PRESS`; with one of the two, that one |
| set `reps`, `setType`, `order` | `repetitionCount`, `setType` (as sent, `ACTIVE` or `REST`), index in `exerciseSets` | count, text, from 0 |
| set `weightKg` | `weight` | Garmin sends grams; 40000 maps to 40 kg. Not yet confirmed on the live account: the live check shows raw and mapped values |
| `steps`, `stepGoal`, `restingHeartRate`, `avgStress`, `bodyBatteryHigh`, `bodyBatteryLow` | `totalSteps`, `dailyStepGoal`, `restingHeartRate`, `averageStressLevel`, `bodyBatteryHighestValue`, `bodyBatteryLowestValue` | count, bpm, 0 to 100 |
| `sleepSeconds`, `sleepScore` | `dailySleepDTO.sleepTimeSeconds`, `dailySleepDTO.sleepScores.overall.value` | seconds, 0 to 100 |
| `sleepStartUtc`, `sleepEndUtc` | `dailySleepDTO.sleepStartTimestampGMT`, `sleepEndTimestampGMT` | Garmin sends epoch milliseconds; stored as ISO 8601 with `Z`, no milliseconds |
| `sleepStartLocal`, `sleepEndLocal` | `dailySleepDTO.sleepStartTimestampLocal`, `sleepEndTimestampLocal` | epoch milliseconds of the wall clock (not UTC): the same number read as UTC gives the owner's local time, stored as ISO 8601 with no zone, like activity `startLocal` |
| `trainingReadiness`, `trainingReadinessLevel` | `score`, `level` of one entry of the list from the Training Readiness endpoint | 0 to 100, Garmin's text (for example `MODERATE`) |
| `hrvLastNightAvg`, `hrvStatus` | `hrvSummary.lastNightAvg`, `hrvSummary.status` | ms, Garmin's text (for example `BALANCED`) |

**Which Training Readiness entry.** The endpoint returns a list, with several entries on a day (the morning value and later updates). The mapper takes the entry Garmin marks `inputContext: "AFTER_WAKEUP_RESET"` (the morning reset; the earliest one if several carry it). If no entry carries that mark, it takes the entry with the earliest `timestamp` (GMT). Entries without a numeric `score` are skipped. A 204, a 404, an empty list or a non list gives null for both fields. The `inputContext` value is from Garmin's usual payload and is not yet confirmed on the live account; the live check prints what was picked.

Dates are local calendar dates as Garmin reports them. "Today" for a sync is the phone's local date of the injected `now` (`localDateOf` in `dates.ts`), never the UTC date.

## Cache (`src/cache`)

`Cache` has two implementations with one test suite: `MemoryCache` and `SqliteCache` over a `SqlDriver` (`exec`, `run`, `all`, `transaction`). Only `drivers/` knows which SQLite runs. `drivers/nodeSqlite.ts` (`node:sqlite`, Node 24) serves Jest and `scripts/`; the app uses the `expo-sqlite` driver. Do not import the Node driver from app code.

Schema: two numbered migrations. `migrations/001_init.ts`: `activities`, `strength_sets`, `daily_summary`, `sync_state`. `migrations/002_name_sleep_readiness.ts`: `ALTER TABLE ADD COLUMN` for `activities.name` and the sleep window and Training Readiness columns of `daily_summary`. A cache written by 001 migrates without losing rows; the new columns are null until a sync covers that day again (the `syncRecent` overlap, or a `syncRange` over older days). `migrate(driver)` applies what `PRAGMA user_version` has not seen, so a second run does nothing. To change the schema add `002_*.ts` and list it in `migrate.ts`; never edit a shipped migration.

Reads (`getActivities`, `getStrengthSessions`, `getDailySummaries`, `getLastSync`) take inclusive local date ranges and touch only the cache, so they work offline. Writes are upserts; a strength session's sets are replaced as a whole. `getStrengthSessionsBatched` returns the same as `getStrengthSessions` in one query for the activities and one for their sets (ids in chunks of 500); the screens use it, as they read all history.

## What "synced" means

`getLastSync()` returns `lastSyncedDate`: every day up to and including it was fetched completely (summary, sleep, HRV, Training Readiness, and sets for that day's strength sessions). It advances one day at a time, after that day is stored. If a run fails, `notSynced` holds the range from the failed day to the end; earlier days stay saved. `lastSyncedDate` moves only for a run that starts on or before `lastSyncedDate + 1` (or, with nothing synced yet, on or before the start of `notSynced`), so a later range never hides a hole. A successful run shrinks `notSynced` only where it covers it, and a new failure widens it. `syncRecent` refills a hole because `lastSyncedDate` stays before it.

`syncRecent({ days = 90, now })` on an empty cache (the live scripts; the app uses the two passes below) fetches the last `days` days up to today. Afterwards it starts at `lastSyncedDate + 1 - 2` days (`OVERLAP_DAYS = 2`), so late sleep, HRV and readiness are corrected. `syncRange({ from, to })` does a fixed range. Running either twice changes nothing but the sync timestamp. Both return `{ ok: true, range, requests }` or `{ ok: false, error, notSynced, requests }`; they do not throw.

## The first sync: two passes, newest first

A cache that never finished a day is filled by `planHistory` and `syncHistory`, not `syncRecent`. `planHistory` records the whole 90 day range as still to fetch (`history_from` and `history_to` in `sync_state`, mirrored in `notSynced`). `syncHistory` takes that range from its newest end, one day at a time: that day's activities, strength sets and summary are stored, `lastSyncedDate` is set if the day is newer, and `history_to` moves to the day before. When nothing is left both keys are removed.

1. **Pass one**: the last `RECENT_DAYS = 9` days (`BASELINE_READY_DAYS + 1`, what Today needs for a verdict and every ring), today first (`syncHistory({ since: recentFrom })`). Today opens when it ends.
2. **Pass two**: the older 81 days, newest to oldest, while the app is in use.

The keys say exactly which days are missing, so a run cut short (the app closed or paused, the network gone, a 429 that did not clear) carries on with those days only and fetches no finished day again. Calls to `syncHistory` take turns; `onActivities` reports the run's workout list (asked for before the first day) and `onDay` each stored day, which is how Today shows the first pass. While days are owed, `lastSyncedDate` covers the newer end only, and `syncRecent` (pull to refresh) does not reach back into the owed range.

The session (`src/session/session.ts`) resumes a pending range when the app starts (with Today up and the "Fetching your data" panel counting it if pass one was not finished; on a later day it then also fetches the days since the plan was made), when it comes back to the foreground, and after a refresh. There is no Android background task: nothing is fetched while the app is closed.

## Pacing and failures (`requester.ts`)

- One request at a time (`MAX_CONCURRENCY = 1`), at least `MIN_REQUEST_GAP_MS = 500` between starts. A first backfill is about 90 x 4 calls (summary, sleep, HRV, readiness) plus one per strength session, a few minutes; the first pass of it is about 20 seconds.
- A 429 (or Garmin's 427) is retried after `retry-after` seconds (capped at 5 minutes) or, without it, a delay of 2 s doubling up to 60 s; at most 3 tries per request, then `TooManyRequests`.
- `Blocked`, `InvalidCredentials` and `NotSignedIn` from `authedFetch`, and any other failure (network, HTTP 5xx), stop the sync at that day and come back in `error`. Nothing retries them.

## Live check

`pnpm garmin:live-sync [--from YYYY-MM-DD --to YYYY-MM-DD] [--show-session YYYY-MM-DD] [--db path]` restores the tokens from `~/.ido-dev/tokens.json`, syncs into `~/.ido-dev/cache.db`, syncs again, and prints requests and seconds per pass, rows per table, strength sessions in the range, sets missing weight or reps, the count of days with a null field per column, the last 7 days of the range (activity names, sleep start and end in local time, readiness score and level, and the null count per new column), and for `--show-session` every distinct raw weight with its mapped kilograms. With no range it runs the 90 day `syncRecent`.

## How to add a field

1. Add it (nullable) to the type in `types.ts`.
2. Map it in `mappers.ts` with the `num` or `str` helper; add it to the made-up fixture and to the "missing" fixture, and to `mappers.test.ts`.
3. Add a column in a new numbered migration (`ALTER TABLE ... ADD COLUMN`), list it in `migrate.ts`, and update `sqliteCache.ts` and `memoryCache.ts` (the shared suite covers both).
4. Add it to the table above. If it needs a new endpoint, add a fetcher and one request per day to the pacing estimate.

## Browser build

`src/cache/idbCache.ts` implements `Cache` over IndexedDB for the web build (see [architecture](../../../docs/architecture.md#web)). It has no SQL migrations: a change to the stored shapes that old records cannot satisfy needs a new database name, and the old database deleted.
