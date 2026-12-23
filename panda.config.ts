import { defineConfig } from "@pandacss/dev";
import { verdantPreset } from "@sustainablewebsites/verdant-design";

export default defineConfig({
  preflight: true,
  // Panda 2 adds no presets of its own: preset-base supplies the utilities
  // and conditions, Verdant the tokens, recipes and layout patterns.
  presets: ["@pandacss/preset-base", verdantPreset],
  theme: {
    extend: {
      // Verdant's container and grid patterns use `md`, but it publishes no
      // breakpoints of its own.
      breakpoints: { sm: "40rem", md: "48rem", lg: "64rem" },
    },
  },
  globalCss: {
    // MapLibre popups keep a white background in dark mode, so their text
    // can't follow the theme.
    ".maplibregl-popup": { color: "#1c1a15" },
  },
  optimize: { removeUnusedTokens: true, removeUnusedKeyframes: true },
  include: ["./src/**/*.{ts,tsx}"],
  exclude: [],
  jsxFramework: "react",
  outdir: "styled-system",
  importMap: "styled-system",
});
