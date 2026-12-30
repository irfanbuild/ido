// Email and password, with the last error in plain words above them. While Garmin is being asked the
// form stays on screen, locked, so nothing can be sent twice.
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { WORDS } from "../../platform/words";
import type { SignInStage } from "../../session/session.ts";
import { useTheme } from "../theme.ts";
import { describeError } from "./messages.ts";
import { Button, Card, Line, Link, Page, s, SlowLine, STAGE_TEXT, Title } from "./ui.tsx";

interface Props {
  email: string;
  password: string;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onSubmit: () => void;
  stage?: SignInStage; // set while Garmin is being asked
  aside?: ReactNode;
  error?: unknown;
  onUseKey?: () => void; // the second way in
  onAbout?: () => void; // opens "How iDo reads your data" at the relay
}

export function SignInForm({ email, password, onEmail, onPassword, onSubmit, stage, aside, error, onUseKey, onAbout }: Props) {
  const theme = useTheme();
  const busy = stage !== undefined;
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [shown, setShown] = useState(false);
  const ready = !busy && email.trim() !== "" && password !== "";
  const submit = (): void => { if (ready) onSubmit(); };
  const field = [s.field, { borderColor: theme.line, backgroundColor: theme.cardOn }];
  const input = [s.input, { color: theme.text }];
  return (
    <Page aside={aside}>
      <Title>Connect Garmin</Title>
      <Line>{WORDS.signInIntro}</Line>
      {error === undefined ? null : (
        <View style={[own.error, { borderColor: theme.error, backgroundColor: theme.card }]}>
          <Text accessibilityRole="alert" style={[own.errorText, { color: theme.error }]}>{describeError(error)}</Text>
        </View>
      )}
      <Card>
        <Text style={[s.label, { color: theme.muted }]}>Email</Text>
        <View style={field}>
          <TextInput accessibilityLabel="Garmin email" style={input} value={email} onChangeText={onEmail} editable={!busy}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" importantForAutofill="yes"
            returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()} />
        </View>
        <Text style={[s.label, { color: theme.muted }]}>Password</Text>
        <View style={field}>
          <TextInput ref={passwordRef} accessibilityLabel="Garmin password" style={input} value={password} onChangeText={onPassword} editable={!busy}
            secureTextEntry={!shown} keyboardType={shown ? "visible-password" : "default"} autoCapitalize="none" autoCorrect={false} autoComplete="password" textContentType="password" importantForAutofill="yes"
            returnKeyType="done" onSubmitEditing={submit} />
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} onPress={() => { setShown(!shown); }} style={own.toggle} hitSlop={8}>
            <Text style={[own.toggleText, { color: theme.sleep }]}>{shown ? "Hide" : "Show"}</Text>
          </Pressable>
        </View>
        <Button label={busy ? STAGE_TEXT[stage] : "Sign in"} onPress={submit} disabled={!ready} busy={busy} />
        {busy ? <SlowLine step={stage} /> : null}
      </Card>
      <Line quiet>{WORDS.signInFootnote}</Line>
      {WORDS.relayNote === null ? null : <Line quiet>{WORDS.relayNote}</Line>}
      {WORDS.relayNote === null || onAbout === undefined ? null : <Link role="link" label="How the relay works" onPress={onAbout} />}
      {onUseKey === undefined ? null : <Link label="Use a Personal API key instead" onPress={onUseKey} disabled={busy} />}
    </Page>
  );
}

const own = StyleSheet.create({
  error: { borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 4, marginBottom: 4 },
  errorText: { fontSize: 14, lineHeight: 20 },
  toggle: { paddingHorizontal: 14, paddingVertical: 12 },
  toggleText: { fontSize: 13, fontWeight: "700" },
});
