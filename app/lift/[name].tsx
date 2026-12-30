import { Redirect, useLocalSearchParams } from "expo-router";
import { LiftScreen } from "../../src/screens/lift/LiftScreen.tsx";
import { liftKey } from "../../src/strength/index.ts";

export default function Lift() {
  const { name } = useLocalSearchParams<{ name: string }>();
  return name ? <LiftScreen exerciseKey={liftKey(name)} /> : <Redirect href="/progress" />;
}
