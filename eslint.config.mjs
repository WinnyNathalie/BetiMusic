import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "desktop/**",
      "out/**",
      "public/sw.js",
      "next-env.d.ts",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "@next/next/no-img-element": "off",
      // Track legacy v1 client hydration effects as warnings during phased v2 extraction
      "react-hooks/set-state-in-effect": "warn",
    },
  },
];

export default eslintConfig;
