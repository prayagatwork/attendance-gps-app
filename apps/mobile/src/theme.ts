import { Platform } from "react-native";

export const colors = {
  ink: "#17201B",
  inkMuted: "#58635D",
  paper: "#F4F7F5",
  surface: "#FFFFFF",
  line: "#D8DFDB",
  lineStrong: "#AEB9B3",
  green: "#006D4C",
  greenSoft: "#DDEFE8",
  blue: "#2C5E87",
  blueSoft: "#E5EEF5",
  amber: "#B96800",
  amberSoft: "#FFF0D8",
  red: "#A53C37",
  redSoft: "#F9E5E3",
  disabled: "#E8ECEA",
  white: "#FFFFFF",
} as const;

export const fonts = {
  display: Platform.select({
    ios: "Avenir Next",
    android: "sans-serif-medium",
  }),
  body: Platform.select({ ios: "System", android: "sans-serif" }),
  mono: Platform.select({ ios: "Menlo", android: "monospace" }),
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;
