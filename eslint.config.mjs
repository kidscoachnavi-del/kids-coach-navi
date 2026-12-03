import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Next.js ビルド成果物および src/ 外の補助スクリプト・テスト・一時ディレクトリを除外
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "scripts/**",
    "tests/**",
    "scratch/**",
    "tmp/**",
    "*.mjs",
    "*.js",
    "*.cjs",
    "*.ts",
  ]),
]);

export default eslintConfig;
