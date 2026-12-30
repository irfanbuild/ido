// EXPO_PUBLIC_DEMO_CLEAN=1, with EXPO_PUBLIC_DEMO=1, hides the "Demo" label in the headers, for marketing
// captures. Nothing else changes. Metro inlines the literals at bundle time.
export const isDemoClean = (): boolean => process.env.EXPO_PUBLIC_DEMO === "1" && process.env.EXPO_PUBLIC_DEMO_CLEAN === "1";

// Whether a header shows the "Demo" label: made-up data, and not a clean capture.
export const showDemoLabel = (demo: boolean | undefined): boolean => demo === true && !isDemoClean();
