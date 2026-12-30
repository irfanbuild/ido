import type { WORDS as PhoneWords } from "./words.ts";

export const WORDS: typeof PhoneWords = {
  welcomeLogin: "iDo never saves your password; it keeps session tokens in this browser to stay signed in.",
  welcomeData: "Your data is kept in this browser. You can disconnect and delete your data and sign-in tokens in More.",
  signInIntro: "iDo signs in to Garmin, then loads your last 90 days.",
  signInFootnote: "iDo never saves your password. This browser keeps session tokens until you disconnect.",
  relayNote: "Sign-in and your data pass through iDo's relay, which keeps no logs or copies.",
  keyKept: "iDo keeps the key in this browser.",
  keyRelayNote: "Your key and your data pass through iDo's relay, which keeps no logs or copies.",
  signInLeft: "Your saved data was deleted, but iDo could not remove your sign-in, so you are still connected. Try again, or clear this site's data in your browser settings.",
  disconnectFailed: "iDo could not delete your saved data or remove your sign-in, so you are still connected. Try again, or clear this site's data in your browser settings.",
  clearStorage: "Clear this site's data in your browser settings.",
  offline: "Offline: showing the numbers saved in this browser.",
};
