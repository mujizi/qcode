import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

const devContentSecurityPolicy = {
  name: "codex-dev-content-security-policy",
  apply: "serve" as const,
  transformIndexHtml(html: string) {
    return html.replace(
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:5197 ws://127.0.0.1:5197"
    );
  }
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve(import.meta.dirname, "src/main/index.ts")
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve(import.meta.dirname, "src/preload/index.ts"),
        output: {
          format: "cjs",
          entryFileNames: "index.cjs"
        }
      }
    }
  },
  renderer: {
    root: resolve(import.meta.dirname, "src/renderer"),
    plugins: [react(), devContentSecurityPolicy],
    server: {
      host: "127.0.0.1",
      port: 5197,
      strictPort: true
    },
    resolve: {
      alias: {
        "@renderer": resolve(import.meta.dirname, "src/renderer/src"),
        "@shared": resolve(import.meta.dirname, "src/shared")
      }
    }
  }
});
