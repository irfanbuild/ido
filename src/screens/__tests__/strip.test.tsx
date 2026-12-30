// The status strip appears once a screen is scrolled, and only where there is a status bar.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ScrollView } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useStatusStrip } from "../StatusStrip.tsx";

function Screen() {
  const { scrollProps, strip } = useStatusStrip();
  return <><ScrollView testID="scroll" {...scrollProps} />{strip}</>;
}
const scrollTo = (y: number) => fireEvent.scroll(screen.getByTestId("scroll"), { nativeEvent: { contentOffset: { y } } });

it("shows the strip while scrolled", async () => {
  await render(<SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 0, left: 0, right: 0 }}><Screen /></SafeAreaInsetsContext.Provider>);
  expect(screen.queryByTestId("status-strip")).toBeNull();
  await scrollTo(40);
  expect(screen.getByTestId("status-strip")).toHaveStyle({ height: 24 });
  await scrollTo(0);
  expect(screen.queryByTestId("status-strip")).toBeNull();
});

it("has no strip without a status bar", async () => {
  await render(<Screen />);
  await scrollTo(40);
  expect(screen.queryByTestId("status-strip")).toBeNull();
});
