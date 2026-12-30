// jest-expo's environment plus `setTimeZone(zone)`. A test file cannot change the zone itself: its
// `process.env` is a copy, so Node never sees the write. This class runs outside the sandbox.
// Use it with the docblock `@jest-environment ./test-setup/tz-environment.cjs`.
const preset = require("jest-expo/jest-preset");
const Base = require(preset.testEnvironment);

module.exports = class TimeZoneEnvironment extends (Base.default ?? Base) {
  async setup() {
    await super.setup();
    this.originalTz = process.env.TZ;
    this.global.setTimeZone = (zone) => { process.env.TZ = zone; };
  }
  async teardown() {
    if (this.originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = this.originalTz;
    await super.teardown();
  }
};
