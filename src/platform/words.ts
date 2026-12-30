// The sentences that depend on where iDo runs and where its data goes. The browser build uses words.web.ts.
export const WORDS = {
  welcomeLogin: "Your Garmin login goes from this phone to Garmin only. iDo never saves your password; it keeps session tokens to stay signed in.",
  welcomeData: "Your data stays on this phone and no iDo server sees it. You can disconnect and delete your data and sign-in tokens in More.",
  signInIntro: "iDo signs in to Garmin from this phone, then loads your last 90 days.",
  signInFootnote: "Your password is sent to Garmin only. It is never saved on this phone.",
  relayNote: null as string | null, // one short line by the sign-in form, with a link to the explainer
  keyKept: "iDo keeps the key on this phone.",
  keyRelayNote: null as string | null, // the same by the Personal API key form
  signInLeft: "Your saved data was deleted, but iDo could not remove your sign-in, so you are still connected. Try again, or clear the app's storage in your phone's settings.",
  disconnectFailed: "iDo could not delete your saved data or remove your sign-in, so you are still connected. Try again, or clear the app's storage in your phone's settings.",
  clearStorage: "Clear the app's storage in your phone's settings.",
  offline: "Offline: showing the numbers saved on this phone.",
};
