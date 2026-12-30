import { Redirect, useLocalSearchParams } from "expo-router";
import { SignalScreen } from "../../src/screens/signal/SignalScreen.tsx";
import { isDetailKey } from "../../src/today/index.ts";

export default function Signal() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return isDetailKey(key) ? <SignalScreen signal={key} /> : <Redirect href="/" />;
}
