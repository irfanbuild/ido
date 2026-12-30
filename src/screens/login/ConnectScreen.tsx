// The connect flow: the welcome screens once, email and password, the MFA code when Garmin asks. Once Garmin
// accepts, the Gate swaps this for the tabs and the first sync shows its progress on Today. Every typed error
// from sign-in is shown in plain words (messages.ts).
import { useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { usePref } from "../../prefs/provider.tsx";
import { WELCOME_SEEN_PREF } from "../../prefs/welcome.ts";
import { isWide } from "../layout.ts";
import { Explainer } from "../more/ExplainerScreen.tsx";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { KeyForm } from "./KeyForm.tsx";
import { isKeyError } from "./messages.ts";
import { MfaForm } from "./MfaForm.tsx";
import { SignInForm } from "./SignInForm.tsx";
import { Page, SlowLine, Waiting } from "./ui.tsx";
import { Welcome, WelcomeAside } from "./Welcome.tsx";

export function ConnectScreen() {
  const session = useSession();
  const state = useSessionState();
  const wide = isWide(useWindowDimensions().width);
  const [welcomeSeen, setWelcomeSeen] = usePref(WELCOME_SEEN_PREF);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false); // `signingIn` after a code stays on the code screen
  const [key, setKey] = useState("");
  const [form, setForm] = useState<"password" | "key">(); // which way in was picked; unset follows the error
  const [dismissed, setDismissed] = useState<unknown>(); // an error left behind with the other form
  // "How the relay works", read from the form and closed back to it. It remembers the state it was opened in: a sign in
  // that fails behind it ends the read, so the form and its error are there when it is closed.
  const [about, setAbout] = useState<string>();
  // Any change of state ends the read, so it cannot come back over a later step (the code sent, then the same
  // state again): the render below ignores it at once, this clears it for good.
  useEffect(() => { setAbout(undefined); }, [state.kind]);

  // Garmin has taken the password once it asks for a code, so drop it then.
  const accepted = state.kind === "mfa";
  useEffect(() => { if (accepted) { setPassword(""); setKey(""); } }, [accepted]);
  // The wide window shows the welcome beside the form, so it counts as seen: turning a tablet
  // to portrait mid-form keeps the form instead of swapping in the welcome pager.
  const asideShown = wide && state.kind === "signedOut";
  useEffect(() => { if (asideShown && !welcomeSeen) setWelcomeSeen(true); }, [asideShown, welcomeSeen, setWelcomeSeen]);

  if (state.kind === "booting") return <Page><Waiting label="Opening iDo…" /><SlowLine step="boot" /></Page>;
  const aside = wide ? { aside: <WelcomeAside /> } : {};
  const stage = state.kind === "signingIn" ? { stage: state.stage } : {};
  if (state.kind === "mfa" || (state.kind === "signingIn" && verifying)) {
    return <MfaForm code={code} onCode={setCode} {...stage} {...aside} onSubmit={() => { setVerifying(true); session.submitMfa(code.trim()); }} />;
  }
  if (state.kind === "connected") return null;
  if (about === state.kind) return <Explainer section="web" onBack={() => { setAbout(undefined); }} />;
  const error = state.kind === "signedOut" ? state.error : undefined;
  // An error means this phone has signed in or tried to before, so it goes straight to the form.
  if (!wide && !welcomeSeen && state.kind === "signedOut" && error === undefined) return <Welcome onDone={() => { setWelcomeSeen(true); }} />;
  const shown = error === dismissed ? undefined : error;
  const pick = (next: "password" | "key"): void => { setForm(next); setDismissed(error); };
  if ((form ?? (isKeyError(error) ? "key" : "password")) === "key") {
    return <KeyForm value={key} onValue={setKey} error={shown} {...stage} {...aside} onAbout={() => { setAbout(state.kind); }} onUsePassword={() => { setKey(""); pick("password"); }}
      onSubmit={() => { setForm("key"); setDismissed(undefined); setVerifying(false); void session.connectKey(key.trim()); }} />;
  }
  return (
    <SignInForm email={email} password={password} onEmail={setEmail} onPassword={setPassword} error={shown} {...stage} {...aside} onUseKey={() => { setPassword(""); pick("key"); }} onAbout={() => { setAbout(state.kind); }}
      onSubmit={() => { setForm("password"); setDismissed(undefined); setVerifying(false); setCode(""); void session.signIn({ username: email.trim(), password }); }} />
  );
}
