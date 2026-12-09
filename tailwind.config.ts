import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#172421",
        moss: "#4f806b",
        canvas: "#f4f5f1"
      }
    }
  },
  plugins: []
};

export default config;
