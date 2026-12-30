// Two projects. "node": the Garmin, cache, session and script suites (ts-jest, no Buffer, Node env).
// "app": React Native screens and the headless demo check (jest-expo preset).
const tsJest = {
  tsconfig: {
    module: "commonjs", moduleResolution: "node10", target: "ES2023", strict: true, esModuleInterop: true,
    allowImportingTsExtensions: true, verbatimModuleSyntax: false, noEmit: false, isolatedModules: true,
  },
};
// testTimeout is a global option (not per project): a cold jest-expo transform can take well over the 5 s default.
module.exports = {
  testTimeout: 60000,
  projects: [
    {
      displayName: "node",
      roots: ["<rootDir>/src", "<rootDir>/scripts"],
      testEnvironment: "node",
      testMatch: ["**/__tests__/**/*.test.ts"],
      setupFiles: ["<rootDir>/test-setup/no-buffer.cjs"],
      transform: { "^.+\\.ts$": ["ts-jest", tsJest] },
    },
    {
      displayName: "app",
      preset: "jest-expo",
      roots: ["<rootDir>/src", "<rootDir>/app"],
      testMatch: ["**/__tests__/**/*.test.tsx"],
    },
  ],
};
