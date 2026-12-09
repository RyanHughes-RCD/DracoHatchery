import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { execSync } from "node:child_process";
import pkg from "./package.json";

function buildInfo(): string {
  let sha = process.env.GITHUB_SHA?.slice(0, 7);
  if (!sha) {
    try {
      sha = execSync("git rev-parse --short HEAD").toString().trim();
    } catch {
      sha = "dev";
    }
  }
  return `${pkg.version} (${sha})`;
}

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the site from /DracoHatchery/.
  base: command === "build" || isPreview ? "/DracoHatchery/" : "/",
  define: { __BUILD_INFO__: JSON.stringify(buildInfo()) },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
  plugins: [
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icons/*.png"],
      manifest: {
        name: "DracoHatchery",
        short_name: "DracoHatchery",
        description: "Breed, raise and adventure with dragons in a cosy forest hatchery.",
        display: "standalone",
        orientation: "portrait",
        background_color: "#142219",
        theme_color: "#142219",
        start_url: ".",
        scope: ".",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,json,woff,woff2}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
}));
