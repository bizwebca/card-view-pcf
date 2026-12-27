import js from "@eslint/js";
import powerApps from "@microsoft/eslint-plugin-power-apps";
import promise from "eslint-plugin-promise";
import react from "eslint-plugin-react";
import globals from "globals";
import ts from "typescript-eslint";

export default [
  { ignores: ["**/generated/**", "out/**", "solution/**", "tests/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...ts.configs.stylistic,
  promise.configs["flat/recommended"],
  powerApps.configs.paCheckerHosted,
  react.configs.flat.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    plugins: { "@microsoft/power-apps": powerApps },
    languageOptions: { globals: { ...globals.browser, ComponentFramework: true } },
    // Record values and the host's page API have no published types.
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_" }],
    },
    settings: { react: { version: "detect" } },
  },
];
