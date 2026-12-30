// Expo reads app.json first and passes it here. The only addition is the date of this build,
// worked out each time the config is read (a build, an export or a start), for the More footer.
module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, buildDate: new Date().toISOString() },
});
