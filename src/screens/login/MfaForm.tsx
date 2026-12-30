// The one code Garmin asks for when the account has a second step.
import type { ReactNode } from "react";
import { Text, TextInput, View } from "react-native";
import type { SignInStage } from "../../session/session.ts";
import { useTheme } from "../theme.ts";
import { Button, Card, Line, Page, s, SlowLine, STAGE_TEXT, Title } from "./ui.tsx";

export function MfaForm({ code, onCode, onSubmit, stage, aside }: { code: string; onCode: (v: string) => void; onSubmit: () => void; stage?: SignInStage; aside?: ReactNode }) {
  const theme = useTheme();
  const busy = stage !== undefined;
  const ready = !busy && code.trim() !== "";
  const submit = (): void => { if (ready) onSubmit(); };
  return (
    <Page aside={aside}>
      <Title>Enter your code</Title>
      <Line>Garmin needs a verification code to finish signing in. It comes by email or text message, or from your authenticator app, as set in your Garmin account.</Line>
      <Card>
        <Text style={[s.label, { color: theme.muted }]}>Verification code</Text>
        <View style={[s.field, { borderColor: theme.line, backgroundColor: theme.cardOn }]}>
          <TextInput accessibilityLabel="Verification code" style={[s.input, { color: theme.text, fontSize: 24, letterSpacing: 6, textAlign: "center" }]} value={code} onChangeText={onCode} editable={!busy} autoFocus
            keyboardType="number-pad" autoCorrect={false} autoComplete="one-time-code" textContentType="oneTimeCode" importantForAutofill="yes" returnKeyType="done" onSubmitEditing={submit} />
        </View>
        <Button label={busy ? STAGE_TEXT[stage] : "Verify"} onPress={submit} disabled={!ready} busy={busy} />
        {busy ? <SlowLine step={stage} /> : null}
      </Card>
      <Line quiet>No code? Check your spam folder. For a new one, close iDo fully, open it and sign in again.</Line>
    </Page>
  );
}
