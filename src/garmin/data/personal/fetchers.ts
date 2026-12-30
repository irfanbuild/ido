// The Personal API as a data source for the sync. Days come from three date-range endpoints, a block
// of days at a time, so 90 days cost twelve calls and not hundreds. It has no Training Readiness and
// no strength sets.
import { addDays } from "../dates.ts";
import { fetchActivities, type Fetchers, type Get } from "../fetchers.ts";
import type { DateRange } from "../types.ts";
import { hrvByDate, mapPersonalDay, sleepByDate, summariesByDate } from "./mappers.ts";

export const BLOCK_DAYS = 28; // sleep takes at most 31 days a call
export const PERSONAL_PAGE_SIZE = 99; // the search's default; asking for more could be cut short unseen

async function fetchBlock(get: Get, { from, to }: DateRange) {
  const summaries = await get(`/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`);
  const sleep = await get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`);
  const hrv = await get(`/hrv-service/hrv/daily/${from}/${to}`);
  return { summaries: summariesByDate(summaries), sleep: sleepByDate(sleep), hrv: hrvByDate(hrv) };
}

export const personalFetchers: Fetchers = {
  activities: (get, range) => fetchActivities(get, range, PERSONAL_PAGE_SIZE),
  strengthSets: null,
  absent: ["trainingReadiness", "trainingReadinessLevel"],
  // Blocks are counted back from the newest day, as the first sync goes; each is read once, when
  // its first day is asked for.
  days(get, range) {
    const blocks = new Map<number, ReturnType<typeof fetchBlock>>();
    return async (date) => {
      const index = Math.floor((Date.parse(range.to) - Date.parse(date)) / 86_400_000 / BLOCK_DAYS);
      let block = blocks.get(index);
      if (!block) {
        const to = addDays(range.to, -index * BLOCK_DAYS);
        const from = addDays(to, 1 - BLOCK_DAYS);
        block = fetchBlock(get, { from: from < range.from ? range.from : from, to });
        blocks.set(index, block);
      }
      const b = await block;
      return mapPersonalDay(date, { summary: b.summaries.get(date), sleep: b.sleep.get(date), hrv: b.hrv.get(date) });
    };
  },
};
