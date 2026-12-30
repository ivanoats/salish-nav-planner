import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "packages/*/dist/**",
    "next-env.d.ts",
    // Generated project artifacts:
    "public/maplibre/**",
    "styled-system/**",
    // Vendored CommonJS helpers installed by UIPro.
    "{.agents/skills,.claude/skills,.gemini/skills,.github/prompts}/{brand,design-system}/scripts/*.cjs",
  ]),
]);

export default eslintConfig;
