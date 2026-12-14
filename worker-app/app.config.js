// Adds build-time settings to app.json. The Google Maps key for the Android jobs map comes from
// the GOOGLE_MAPS_ANDROID_KEY environment variable on EAS (never stored in the code). Without it
// the Android app still builds; it just shows the job list without the map.
module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  if (!key) return config;
  return { ...config, android: { ...config.android, config: { ...(config.android?.config || {}), googleMaps: { apiKey: key } } } };
};
