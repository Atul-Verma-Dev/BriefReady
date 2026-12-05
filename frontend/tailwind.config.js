/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#05060b",
          900: "#080a11",
          850: "#0b0e17",
          800: "#0f1320",
          700: "#161b2b",
          600: "#222941",
          500: "#39415d",
          400: "#5d6684",
          300: "#8b93ad",
          200: "#b9bfd3",
          100: "#e7e9f2",
          50: "#f5f6fa",
        },
        accent: {
          violet: "#8b7cff",
          indigo: "#6d5dfc",
          cyan: "#4fe3e8",
          lime: "#c6f6a6",
          amber: "#ffbe7a",
          rose: "#ff6e8a",
          pink: "#ff8ac2",
        },
      },
      fontFamily: {
        sans: ["Geist", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Geist", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["'Geist Mono'", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        "4xl": "2rem",
      },
      boxShadow: {
        glow: "0 0 46px -12px rgba(139,124,255,.6)",
        "glow-cyan": "0 0 46px -14px rgba(79,227,232,.45)",
        panel: "0 40px 120px -60px rgba(0,0,0,.95)",
      },
      keyframes: {
        shine: {
          "0%": { transform: "translateX(-150%) skewX(-14deg)" },
          "60%, 100%": { transform: "translateX(260%) skewX(-14deg)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-8px)" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: ".45" },
          "50%": { opacity: "1" },
        },
        drift: {
          "0%, 100%": { transform: "translate3d(-2%, 0, 0) scale(1)" },
          "50%": { transform: "translate3d(2%, -2%, 0) scale(1.06)" },
        },
        scan: {
          "0%": { transform: "translateY(-120%)" },
          "100%": { transform: "translateY(900%)" },
        },
      },
      animation: {
        shine: "shine 3.6s cubic-bezier(.4,0,.2,1) infinite",
        float: "float 7s ease-in-out infinite",
        "pulse-soft": "pulseSoft 3.2s ease-in-out infinite",
        drift: "drift 26s ease-in-out infinite",
        scan: "scan 7s linear infinite",
      },
    },
  },
  plugins: [],
};
