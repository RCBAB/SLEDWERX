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
    "next-env.d.ts",
    // Generated from the database migrations by `npm run db:types`.
    "src/lib/supabase/database.types.ts",
    "playwright-report/**",
    "test-results/**",
    // iOS proof of concept: its own package, not part of the website.
    "mobile/**",
  ]),
]);

export default eslintConfig;
