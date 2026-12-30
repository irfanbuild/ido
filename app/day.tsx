import { useLocalSearchParams } from "expo-router";
import { DayScreen } from "../src/screens/day/DayScreen.tsx";

// `?date=YYYY-MM-DD` shows that day; anything else, the day Home shows.
export default function Day() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  const real = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`));
  return real ? <DayScreen key={date} date={date} /> : <DayScreen />;
}
