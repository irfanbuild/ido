import { useMemo } from "react";
import { usePref } from "./provider.tsx";
import { LAYOUT, mergeCards, TODAY_CARDS_PREF, type CardSetting } from "./todayCards.ts";

export function useTodayCards(): [CardSetting[], (next: CardSetting[]) => void] {
  const [stored, set] = usePref(TODAY_CARDS_PREF);
  return [useMemo(() => mergeCards(stored), [stored]), (next) => { set([...next, LAYOUT]); }];
}
