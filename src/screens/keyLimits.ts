// What a Personal API key connection cannot show: Garmin's API for it has no Training
// Readiness and no strength sets. One place, for every screen that has to say so.
import type { CardKey } from "../prefs/todayCards.ts";
import type { SessionState } from "../session/session.ts";
import type { BadgeId } from "../streaks/index.ts";

export const NEEDS_SIGN_IN = "Needs Garmin sign-in";
export const SETS_NEED_SIGN_IN = "Strength sets need Garmin sign-in";

export const usesKey = (state: SessionState): boolean => state.kind === "connected" && state.method === "personalKey";
export const unavailableTiles = (state: SessionState): CardKey[] => (usesKey(state) ? ["readiness"] : []);
export const needsSets = (badge: BadgeId): boolean => badge === "volume-doubled" || badge === "first-pr";
