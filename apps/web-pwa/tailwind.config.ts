import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: "#0d0f14",
          secondary: "#151821",
          surface: "#1c202b",
        },
        accent: {
          blue: "var(--color-primary, #4f8cff)",
          purple: "var(--color-accent, #a855f7)",
        },
      },
    },
  },
  plugins: [],
};

export default config;
