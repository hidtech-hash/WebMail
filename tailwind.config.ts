import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f0f7f3",
          100: "#d9ebe1",
          200: "#b3d7c3",
          300: "#82bc9f",
          400: "#4f9c78",
          500: "#2f815d",
          600: "#206748",
          700: "#1a533b",
          800: "#154230",
          900: "#0f3324",
          950: "#091f16",
        },
      },
    },
  },
  plugins: [],
};

export default config;
