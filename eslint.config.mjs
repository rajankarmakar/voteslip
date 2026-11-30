import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // XSS: voter/candidate text must always render as plain text (spec §7 XSS).
      "react/no-danger": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned (spec §7).",
        },
      ],
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
    },
  },
  {
    // Spec §6.4: only lib/db/tenant.ts may import the raw db client (everything else uses withUser).
    files: ["**/*.{ts,tsx}"],
    ignores: ["lib/db/tenant.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^@/lib/db/client$|/db/client$|^\\./client$)",
              message: "Import withUser from @/lib/db/tenant instead of the raw db client (spec §6.4).",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "design/**",
    "public/**",
  ]),
]);

export default eslintConfig;
