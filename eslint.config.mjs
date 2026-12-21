// ESLint sin eslint-config-next: su cadena de dependencias trae braces <=3.0.3 (GHSA-vfj7-8cjw-p6xm, alta)
// y no existe versión corregida. Ver docs/decisiones/0003-eslint-sin-config-next.md.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";

export default tseslint.config(
  {
    ignores: [".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts", "node_modules/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks, "jsx-a11y": jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.strict.rules,
      // Sin eval ni equivalentes (coherente con la CSP sin 'unsafe-eval' en producción).
      "no-eval": "error",
      "no-implied-eval": "off",
      "@typescript-eslint/no-implied-eval": "error",
      "no-new-func": "error",
      // Los secretos y el entorno se leen solo desde src/lib/config.
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Leer el entorno solo desde src/lib/config/env.ts (o el proxy para NODE_ENV).",
        },
      ],
    },
  },
  {
    files: ["src/lib/config/**", "src/proxy.ts"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    // node:test devuelve promesas que el propio runner espera.
    files: ["tests/**/*.ts"],
    rules: { "@typescript-eslint/no-floating-promises": "off" },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: { process: "readonly", console: "readonly", fetch: "readonly", URL: "readonly" },
    },
  },
);
