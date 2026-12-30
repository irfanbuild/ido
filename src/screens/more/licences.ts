// The direct dependencies in package.json that ship in the app, with the licence each one's own
// package.json names. Kept by hand; a test fails if this list and package.json differ.
export const LICENCES: { name: string; licence: string }[] = [
  { name: "@expo/metro-runtime", licence: "MIT" },
  { name: "@scure/base", licence: "MIT" },
  { name: "expo", licence: "MIT" },
  { name: "expo-constants", licence: "MIT" },
  { name: "expo-crypto", licence: "MIT" },
  { name: "expo-linking", licence: "MIT" },
  { name: "expo-router", licence: "MIT" },
  { name: "expo-secure-store", licence: "MIT" },
  { name: "expo-splash-screen", licence: "MIT" },
  { name: "expo-sqlite", licence: "MIT" },
  { name: "expo-status-bar", licence: "MIT" },
  { name: "react", licence: "MIT" },
  { name: "react-dom", licence: "MIT" },
  { name: "react-native", licence: "MIT" },
  { name: "react-native-safe-area-context", licence: "MIT" },
  { name: "react-native-screens", licence: "MIT" },
  { name: "react-native-svg", licence: "MIT" },
  { name: "react-native-web", licence: "MIT" },
];
