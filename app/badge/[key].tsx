import { useLocalSearchParams } from "expo-router";
import { BadgeNotFound, BadgeScreen } from "../../src/screens/badges/BadgeScreen.tsx";
import { isBadgeId } from "../../src/streaks/index.ts";

export default function BadgeDetail() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return isBadgeId(key) ? <BadgeScreen id={key} /> : <BadgeNotFound />;
}
