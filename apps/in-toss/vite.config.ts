import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import aitDevtools from "@apps-in-toss/devtools/unplugin";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [aitDevtools.vite(), react(), tailwindcss()],
  resolve: {
    alias: {
      "galmuri/dist/galmuri.css": fileURLToPath(
        new URL("./src/fonts.css", import.meta.url),
      ),
      "@/components/objection/ObjectionSlot": fileURLToPath(
        new URL("./src/ObjectionSlot.tsx", import.meta.url),
      ),
      "@": fileURLToPath(new URL("../../src", import.meta.url)),
      "next/link": fileURLToPath(new URL("./src/Link.tsx", import.meta.url)),
    },
    dedupe: ["react", "react-dom", "jotai", "@tanstack/react-query"],
  },
  publicDir: "../../public",
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "dist" },
});
