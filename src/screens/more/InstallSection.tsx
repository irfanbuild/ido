// More: a row that installs iDo. Only shown where that can do something (see useInstall), never once installed.
import { View } from "react-native";
import { Coach } from "../install/Coach.tsx";
import { useInstallAction } from "../install/useInstall.tsx";
import type { Theme } from "../tokens.ts";
import { Item, Section } from "./rows.tsx";

export function InstallSection({ theme }: { theme: Theme }) {
  const { state, coach, press, close, buttonRef, expanded } = useInstallAction();
  if (!state.canInstall) return null;
  return (
    <Section theme={theme} title="Install">
      <Item ref={buttonRef} theme={theme} icon="download" title="Install iDo" sub="Add it to your home screen for one-tap access." {...(expanded === undefined ? {} : { expanded })} onPress={() => { void press(); }} />
      {coach && state.platformHint !== "other" ? <View style={{ paddingBottom: 8 }}><Coach theme={theme} hint={state.platformHint} onClose={close} /></View> : null}
    </Section>
  );
}
