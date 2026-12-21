// Figtree, the app lettering (same as the customer app). Loaded once in App.js.
/* global require */
export const FIGTREE = {
  "Figtree-500": require("../../assets/fonts/Figtree-500.ttf"),
  "Figtree-600": require("../../assets/fonts/Figtree-600.ttf"),
  "Figtree-700": require("../../assets/fonts/Figtree-700.ttf"),
  "Figtree-800": require("../../assets/fonts/Figtree-800.ttf"),
  "Figtree-900": require("../../assets/fonts/Figtree-900.ttf"),
};
/** Style for a weight: 500 | 600 | 700 | 800 | 900. */
export const ff = (weight) => ({ fontFamily: `Figtree-${weight}` });
