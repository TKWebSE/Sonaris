// Adds a separate trial identity for CI builds only (SONARIS_TRIAL=1).
// Without the variable the configuration in app.json is returned unchanged,
// so the existing com.tkwebse.spoootify build and its data stay as they are.
module.exports = ({ config }) => {
  if (process.env.SONARIS_TRIAL !== '1') return config;
  return {
    ...config,
    name: 'Sonaris 試用',
    version: '0.1.0-trial',
    ios: { ...config.ios, bundleIdentifier: 'io.github.tkwebse.sonaris.trial' },
    android: {
      ...config.android,
      package: 'io.github.tkwebse.sonaris.trial',
      versionCode: 1,
      allowBackup: false,
    },
  };
};
