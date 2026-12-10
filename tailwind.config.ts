import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#172421",
        moss: "#7fc4a3",
        canvas: "#101714"
      }
    }
  },
  plugins: []
};

export default config;
