// Colours, photos and layout for the new design. Light-mode values; tc()/themed() make the dark
// versions. useLayout keeps screens comfortable on small phones, big phones and tablets.
import { useWindowDimensions } from "react-native";

export const U = {
  green: "#0F6B4C",
  greenDark: "#0A4A35",
  mint: "#E8F4EE",
  ink: "#0F1F18",
  sub: "#5E6E66",
  faint: "#8A9690",
  line: "#E6ECE9",
  bg: "#F6F8F7",
  card: "#FFFFFF",
  amber: "#B7791F",
  red: "#E5484D",
};

// Cleaniq's own photos (from the website), bundled with the app.
export const PHOTOS = {
  hero: require("../../assets/photos/hero.jpg"),
  regular: require("../../assets/photos/regular.webp"),
  deep: require("../../assets/photos/deep.webp"),
  tenancy: require("../../assets/photos/tenancy.webp"),
  office: require("../../assets/photos/office.webp"),
  general: require("../../assets/photos/general.webp"),
  carpet: require("../../assets/photos/carpet.webp"),
  oven: require("../../assets/photos/oven.webp"),
  construction: require("../../assets/photos/construction.webp"),
  airbnb: require("../../assets/photos/airbnb.jpg"),
};
/** The right photo for a service name. */
export function photoFor(name = "") {
  const n = String(name).toLowerCase();
  if (n.includes("tenancy") || n.includes("move")) return PHOTOS.tenancy;
  if (n.includes("deep")) return PHOTOS.deep;
  if (n.includes("office") || n.includes("commercial")) return PHOTOS.office;
  if (n.includes("airbnb") || n.includes("holiday")) return PHOTOS.airbnb;
  if (n.includes("carpet") || n.includes("rug")) return PHOTOS.carpet;
  if (n.includes("oven")) return PHOTOS.oven;
  if (n.includes("construct") || n.includes("builder")) return PHOTOS.construction;
  if (n.includes("general")) return PHOTOS.general;
  return PHOTOS.regular;
}

/**
 * Screen size helpers. Phones get the full width; on tablets the content stays a comfortable
 * width in the middle, and grids get more columns.
 */
export function useLayout() {
  const { width, fontScale } = useWindowDimensions();
  const maxWidth = 720;
  const inner = Math.min(width, maxWidth);
  const cols = inner >= 640 ? 3 : 2;
  return {
    width,
    small: width < 360,
    wide: width >= 700,
    cols,
    gutter: width < 360 ? 14 : 20,
    // Put this on a ScrollView's contentContainerStyle (or a wrapper View).
    frame: { width: "100%", maxWidth, alignSelf: "center" },
    bigText: fontScale > 1.2,
  };
}
