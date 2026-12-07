import { defineConfig } from "vite";
export default defineConfig({
  clearScreen: false,
  base: "./",
  build: { target: "es2022", outDir: "dist", rollupOptions: { input: { main: "index.html", sim: "sim.html" } } },
  server: { port: 1420, strictPort: true },
  test: { include: ["tests/**/*.test.ts"] },
});
