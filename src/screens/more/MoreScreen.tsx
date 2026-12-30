// More: Garmin, Today, Look, Your data, Help and a footer (docs/architecture.md, "More tab and prefs").
// Built to the design of 26-12-2026. Counts come from the cache through the session's state.
import Constants from "expo-constants";
import { WORDS } from "../../platform/words";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { localDateOf } from "../../garmin/data/dates.ts";
import { usePref } from "../../prefs/provider.tsx";
import { THEME_PREF, type ThemeChoice } from "../../prefs/theme.ts";
import { useSession, useSessionState } from "../../session/provider.tsx";
import { useWide } from "../layout.ts";
import { describeError } from "../login/messages.ts";
import { useStatusStrip } from "../StatusStrip.tsx";
import { useTabBarSpace } from "../tabSpace.ts";
import { useTheme } from "../theme.ts";
import { formatAge } from "../today/TodayScreen.tsx";
import { LICENSE_URL, REPO_URL } from "../landing/links.ts";
import { ConfirmDialog, useConfirm } from "./ConfirmDialog.tsx";
import { InstallSection } from "./InstallSection.tsx";
import { LICENCES } from "./licences.ts";
import { Badge, Button, Divider, Footer, Item, Note, Section, Segment, TextLink } from "./rows.tsx";

export const SITE_URL = "https://getido.app";
export { REPO_URL };
export const FEEDBACK_URL = `${REPO_URL}/issues/new`;
// The export goes to the share sheet as text, and Android drops an app that hands over more than about
// 500 KB (two bytes a character). Above this we say so instead of trying.
export const EXPORT_LIMIT = 250_000;
const open = (url: string): void => { Linking.openURL(url).catch(() => undefined); };
const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
// Garmin's display name is sometimes an internal id, which means nothing to the user.
const isId = (name: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "App version 1.0.0, build date 26 Dec 2026". A missing or unreadable date says "unknown".
export function versionLine(version: unknown, builtAt: unknown): string {
  const d = typeof builtAt === "string" ? new Date(builtAt) : null;
  const date = d && !Number.isNaN(d.getTime()) ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : "unknown";
  return `App version ${typeof version === "string" ? version : "unknown"}, build date ${date}`;
}

export function MoreScreen({ now = Date.now }: { now?: () => number }) {
  const session = useSession();
  const state = useSessionState();
  const theme = useTheme();
  const wide = useWide();
  const [choice, setChoice] = usePref(THEME_PREF);
  const [syncing, setSyncing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const busy = useRef(false); // two presses in one frame both see `syncing` false
  const { confirm, ask, close } = useConfirm();
  const [exportError, setExportError] = useState<string | null>(null);
  const [licencesOpen, setLicencesOpen] = useState(false);
  const { top, scrollProps, strip } = useStatusStrip();
  const bottom = useTabBarSpace();
  if (state.kind !== "connected") return null;
  const demo = state.demo === true;
  const { counts, lastSyncAt } = state.info;
  const web = Platform.OS === "web";
  // Where the history is. The web build keeps it in the browser.
  const place = web ? "in this browser" : "on this phone";
  const from = web ? "from this browser" : "from this phone";
  const empty = counts.activities + counts.dailySummaries + counts.strengthSets === 0;
  const byKey = state.method === "personalKey";

  const sync = async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setSyncing(true);
    try { await session.syncNow(); } finally { busy.current = false; setSyncing(false); }
  };
  const remove = async (): Promise<void> => {
    setRemoving(true);
    try { await session.disconnect(); } finally { setRemoving(false); }
  };
  const share = async (): Promise<void> => {
    try {
      const data = await session.exportData();
      const json = JSON.stringify({ app: "iDo", exportedAt: new Date(now()).toISOString(), ...data });
      if (json.length > EXPORT_LIMIT) setExportError("There is too much data to share as text. A file export is still to come.");
      else await Share.share({ title: `ido-export-${localDateOf(now())}.json`, message: json });
    } catch {
      setExportError("The export did not work. Your data is unchanged. Try again.");
    }
  };
  const askExport = (): void => {
    setExportError(null);
    if (empty) { setExportError("There is no data to export yet."); return; }
    ask({ title: "Export my data", icon: "download", action: "Export", onConfirm: () => { void share(); }, lines: [
      `One JSON file's worth of text: ${counts.dailySummaries} days of health readings, ${counts.activities} activities and ${counts.strengthSets} strength sets, with the sync dates.`,
      byKey ? "Your key and sign-in tokens are not in it." : "Your password and sign-in tokens are not in it.",
      "You choose where it goes.",
    ] });
  };
  const askDelete = (): void => ask({ title: "Delete my data?", icon: "trash", destructive: true, action: "Delete data", onConfirm: () => { void remove(); }, lines: [
    byKey ? `This removes iDo's saved history and your Personal API key ${from}.` : `This removes iDo's saved history and Garmin connection ${from}.`,
    "Your data in Garmin will not be deleted.",
    "You'll need to connect again to sync.",
  ] });
  const askSignOut = (): void => ask({ title: "Sign out of iDo?", icon: "trash", destructive: true, action: "Sign out", onConfirm: () => { void remove(); }, lines: [
    byKey ? `Signing out removes your Personal API key and iDo's saved history ${from}.` : `Signing out removes iDo's sign-in and saved history ${from}.`,
    "Your data in Garmin will not be deleted.",
    "You'll need to connect again to sync.",
    ...(byKey ? ["To switch the key off, delete it in Garmin Connect."] : []),
  ] });
  // A demo cannot sign in. In a browser the real app is a link away; a demo build says where to get it.
  const connectGarmin = (): void => {
    if (web) open(SITE_URL);
    else ask({ title: "Connect Garmin", icon: "person", lines: ["This is a demo build. Install the iDo app from getido.app to connect your Garmin."] });
  };

  const garmin = (
    <Section theme={theme} title="Garmin">
      {demo ? (
        <View style={s.block}>
          <Text style={[s.big, { color: theme.text }]}>You're looking at demo data.</Text>
          <Note theme={theme} text="Connect with your Garmin sign-in to see your own." />
          <Button theme={theme} label="Connect Garmin" onPress={connectGarmin} />
        </View>
      ) : (
        <View style={s.block}>
          <View style={s.account}>
            <Badge color={state.offline ? theme.watch : theme.good} icon={state.offline ? "sync" : "tick"} />
            <View style={s.grow}>
              <Text style={[s.big, { color: theme.text }]}>{isId(state.displayName) ? "Garmin account" : state.displayName}</Text>
              <Note theme={theme} text={byKey ? "Personal API key" : "Garmin sign-in"} />
            </View>
            <Text style={[s.status, { color: state.offline ? theme.watch : theme.good }]}>{state.offline ? "Offline" : "Connected"}</Text>
          </View>
          <Note theme={theme} text={`Last synced ${formatAge(lastSyncAt, now())}`} />
          {state.offline ? <Note theme={theme} text={`Showing the numbers saved ${place}.`} /> : null}
          {state.syncError !== undefined && !syncing ? <Note theme={theme} color={theme.error} text={`The last sync did not finish. ${describeError(state.syncError)} Your saved history is still here.`} /> : null}
          {state.disconnectError ? <Note theme={theme} color={theme.error} text={state.disconnectError === "allLeft" ? WORDS.disconnectFailed : WORDS.signInLeft} /> : null}
          <View style={s.buttons}>
            <Button theme={theme} style={s.main} icon="sync" label={syncing ? "Syncing…" : "Sync now"} disabled={syncing || removing} onPress={() => { void sync(); }} />
            <Button theme={theme} style={s.side} kind="outline" label="Sign out" disabled={removing} onPress={askSignOut} />
          </View>
        </View>
      )}
    </Section>
  );
  const today = (
    <Section theme={theme} title="Today" style={wide ? s.half : undefined}>
      <Item theme={theme} icon="grid" title="Home tiles" sub="Show, hide and reorder" onPress={() => { router.push("/today-cards"); }} />
      <Divider theme={theme} />
      <View style={s.block}><Note theme={theme} text="Some tiles appear once Garmin has the data." /></View>
    </Section>
  );
  const look = (
    <Section theme={theme} title="Look" style={wide ? s.half : undefined}>
      <Segment theme={theme} label="Theme" options={THEMES} selected={choice} onSelect={setChoice} />
    </Section>
  );

  return (
    <View style={[s.root, { backgroundColor: theme.page }]}>
      <ScrollView testID="more-scroll" contentContainerStyle={[s.screen, { paddingTop: top, paddingBottom: bottom }]} {...scrollProps}>
        <Text style={[s.title, { color: theme.text }]} accessibilityRole="header">More</Text>
        {garmin}
        <View testID="today-look" style={wide ? s.pair : s.stack}>{today}{look}</View>
        <InstallSection theme={theme} />

        <Section theme={theme} title="Your data">
          <View style={s.block}>
            <Text style={[s.lead, { color: theme.text }]}>{demo ? "Demo data is kept in memory." : `Your history stays ${place}.`}</Text>
            <Note theme={theme} text={demo ? "It is made up, and gone when the app closes." : "Health readings, activities and strength history are stored locally."} />
            <View style={s.start}><TextLink theme={theme} label="How the relay works" onPress={() => { router.push({ pathname: "/how-ido-reads", params: { section: "web" } }); }} /></View>
          </View>
          <Divider theme={theme} />
          {/* No web download yet, and most desktop browsers have no share sheet. */}
          <Item theme={theme} icon="download" title="Export my data" disabled={demo || web} {...(web ? { sub: "Export on the web comes soon. Use the app on your phone." } : demo ? { sub: "Not for demo data: none of it is yours." } : {})} onPress={askExport} />
          {exportError ? <Note theme={theme} color={theme.error} text={exportError} /> : null}
          {demo ? null : (
            <>
              <Divider theme={theme} />
              <Item theme={theme} icon="trash" title={removing ? "Deleting…" : "Delete my data"} color={theme.destructive} disabled={removing} onPress={askDelete} />
            </>
          )}
        </Section>

        <Section theme={theme} title="Help">
          <Item theme={theme} icon="message" title="Send feedback" role="link" onPress={() => open(FEEDBACK_URL)} />
          <Divider theme={theme} />
          <Item theme={theme} icon="book" title="How iDo reads your data" onPress={() => { router.push("/how-ido-reads"); }} />
        </Section>

        <Footer theme={theme}>
          <Note theme={theme} text={versionLine(Constants.expoConfig?.version, Constants.expoConfig?.extra?.buildDate)} />
          <View style={s.links}>
            <TextLink theme={theme} label="getido.app" onPress={() => open(SITE_URL)} />
            <TextLink theme={theme} label="Source on GitHub" onPress={() => open(REPO_URL)} />
            <TextLink theme={theme} label="MIT licence" onPress={() => open(LICENSE_URL)} />
          </View>
          <Note theme={theme} text="Not affiliated with Garmin" />
          <TextLink theme={theme} role="button" label="Licences" color={theme.muted} expanded={licencesOpen} onPress={() => setLicencesOpen((o) => !o)} />
          {licencesOpen ? LICENCES.map((l) => <Note key={l.name} theme={theme} text={`${l.name}: ${l.licence}`} />) : null}
        </Footer>
      </ScrollView>
      {strip}
      <ConfirmDialog theme={theme} confirm={confirm} onClose={close} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  screen: { gap: 20, width: "100%", maxWidth: 926, alignSelf: "center" }, // 894 of cards and 16 a side
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, marginHorizontal: 16, marginTop: 16 },
  stack: { gap: 20 },
  pair: { flexDirection: "row", alignItems: "flex-start" },
  half: { flex: 1 },
  block: { gap: 10, paddingVertical: 8 },
  account: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  big: { fontSize: 21, fontWeight: "700" },
  lead: { fontSize: 17, fontWeight: "700" },
  status: { fontSize: 15, fontWeight: "700" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  main: { flexGrow: 2, flexBasis: 180 },
  side: { flexGrow: 1, flexBasis: 100 },
  start: { alignItems: "flex-start" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 32 },
});
