// The second way in: a Personal API key made in Garmin Connect. One masked field. The key lives in the
// connect screen's state until Garmin takes it, then in the token store only.
import type { ReactNode } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { WORDS } from "../../platform/words";
import type { SignInStage } from "../../session/session.ts";
import { useTheme } from "../theme.ts";
import { describeError } from "./messages.ts";
import { Button, Card, Line, Link, Page, s, SlowLine, STAGE_TEXT, Title } from "./ui.tsx";

export const KEY_SETTINGS_URL = "https://connect.garmin.com/app/settings/personalApiToken";

interface Props {
  value: string;
  onValue: (v: string) => void;
  onSubmit: () => void;
  onUsePassword: () => void;
  stage?: SignInStage; // set while the key is being checked
  aside?: ReactNode;
  error?: unknown;
  onAbout?: () => void; // opens "How iDo reads your data" at the relay
}

export function KeyForm({ value, onValue, onSubmit, onUsePassword, stage, aside, error, onAbout }: Props) {
  const theme = useTheme();
  const busy = stage !== undefined;
  const ready = !busy && value.trim() !== "";
  const submit = (): void => { if (ready) onSubmit(); };
  return (
    <Page aside={aside}>
      <Title>Use a Personal API key</Title>
      <Line>{`Create one in Garmin Connect on the web: Settings, Personal API. ${WORDS.keyKept}`}</Line>
      <Line quiet>A key gives no Training Readiness and no strength sets. Signing in with your Garmin email has both.</Line>
      <Link role="link" label="Open the key page in Garmin Connect" onPress={() => { Linking.openURL(KEY_SETTINGS_URL).catch(() => undefined); }} />
      {error === undefined ? null : (
        <View style={[own.error, { borderColor: theme.error, backgroundColor: theme.card }]}>
          <Text accessibilityRole="alert" style={[own.errorText, { color: theme.error }]}>{describeError(error)}</Text>
        </View>
      )}
      <Card>
        <Text style={[s.label, { color: theme.muted }]}>Personal API key</Text>
        <View style={[s.field, { borderColor: theme.line, backgroundColor: theme.cardOn }]}>
          <TextInput accessibilityLabel="Personal API key" style={[s.input, { color: theme.text }]} value={value} onChangeText={onValue} editable={!busy}
            secureTextEntry autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="off" importantForAutofill="no"
            returnKeyType="done" onSubmitEditing={submit} />
        </View>
        <Button label={busy ? STAGE_TEXT[stage] : "Connect"} onPress={submit} disabled={!ready} busy={busy} />
        {busy ? <SlowLine step={stage} /> : null}
      </Card>
      {WORDS.keyRelayNote === null ? null : <Line quiet>{WORDS.keyRelayNote}</Line>}
      {WORDS.keyRelayNote === null || onAbout === undefined ? null : <Link role="link" label="How the relay works" onPress={onAbout} />}
      <Link label="Sign in with your Garmin email instead" onPress={onUsePassword} disabled={busy} />
    </Page>
  );
}

const own = StyleSheet.create({
  error: { borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 4, marginBottom: 4 },
  errorText: { fontSize: 14, lineHeight: 20 },
});
