// ido-only tests (not vendored from Hexaship): the Expo React Native and Firebase rules in this repo's PROTECTED.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProtected, touchedRules } from "../src/protected.ts";

const root = join(import.meta.dirname, "../../..");
const { rules, errors } = parseProtected(readFileSync(join(root, "PROTECTED"), "utf8"));

describe("ido PROTECTED: app signing, release config, Firebase, secrets", () => {
  it("parses with no errors", () => {
    expect(errors).toEqual([]);
  });
  it("protects signing and release config", () => {
    for (const f of [
      "android/app/release.keystore", "android/app/debug.keystore", "upload.jks", "android/app/build.gradle", "android/app/build.gradle.kts", "android/gradle.properties",
      "android/app/src/main/AndroidManifest.xml", "ios/ido/Info.plist", "ios/ido/ido.entitlements", "AuthKey_ABC.p8", "dist.p12", "ido.mobileprovision",
      "eas.json", "app.json", "app.config.ts", "app.config.js", "credentials.json", "store.config.json", "metro.config.js", "babel.config.js", "jest.config.ts", "jest.setup.ts",
    ]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });
  it("protects the native projects, EAS and Expo build inputs, other lockfiles and jest mocks", () => {
    for (const f of [
      "android/build.gradle", "android/settings.gradle", "android/settings.gradle.kts", "android/gradle/wrapper/gradle-wrapper.properties", "android/gradle/wrapper/gradle-wrapper.jar",
      "android/gradlew", "android/app/src/release/AndroidManifest.xml", "android/app/proguard-rules.pro",
      "ios/.xcode.env", "ios/.xcode.env.local", "ios/Podfile", "ios/Podfile.lock", "ios/ido.xcodeproj/project.pbxproj",
      ".easignore", "react-native.config.js", "plugins/withGarmin.js", "yarn.lock", "package-lock.json", "bun.lock", "bun.lockb", "npm-shrinkwrap.json",
      "__mocks__/expo-secure-store.ts", "src/cache/__mocks__/driver.ts",
    ]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });
  it("protects Firebase wiring and security rules", () => {
    for (const f of ["google-services.json", "android/app/google-services.json", "ios/ido/GoogleService-Info.plist", "firebase.json", ".firebaserc", "firestore.rules", "storage.rules", "database.rules.json", "firestore.indexes.json", "firebase/firestore.rules"]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });
  it("protects the web relay: its allowlist and deploy config", () => {
    for (const f of ["src/relay/handler.ts", "src/relay/client.ts", "relay/wrangler.toml", "relay/README.md"]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });

  it("protects the pipeline, secrets, sign-in, schema and the reviewer prompts", () => {
    for (const f of [
      ".github/workflows/gates.yml", ".github/pull_request_template.md", "PROTECTED", "DOCMAP", "ci/checks/docs.ts", "packages/gates/src/protected.ts", "pnpm-workspace.yaml",
      "secrets/garmin.txt", "certs/server.pem", "keys/x.key", "service-account.json", ".env", ".env.production",
      "src/garmin/auth/login.ts", "src/screens/login/index.tsx", "src/cache/migrations/001.sql", "reviewer/prompts/review.md",
    ]) {
      expect(touchedRules(rules, [f]).length, f).toBeGreaterThan(0);
    }
  });
  it("does not protect ordinary app code and docs", () => {
    for (const f of ["src/today/rules.ts", "src/screens/today/index.tsx", "app/(tabs)/index.tsx", "assets/icon.png", "docs/architecture.md", "README.md", "docs/intents/001-x.md"]) {
      expect(touchedRules(rules, [f]), f).toEqual([]);
    }
  });
});
