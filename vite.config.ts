import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

/** Large, rarely changing libraries get files of their own, which browsers can keep across releases. */
const LIBRARY_CHUNKS: [chunk: string, packages: RegExp][] = [
  ["react", /^(react|react-dom|scheduler|react-router|react-router-dom)$/],
  ["supabase", /^@supabase\//],
  ["query", /^@tanstack\//],
  ["charts", /^(recharts|recharts-scale|react-smooth|victory-vendor|d3-.*|decimal\.js-light)$/],
  ["mapbox", /^(mapbox-gl|@mapbox\/mapbox-gl-draw)$/],
  ["i18n", /^(i18next.*|react-i18next)$/],
  // PDF export only; loaded when a report is downloaded.
  ["pdf", /^(jspdf|jspdf-autotable)$/],
  ["pdf-extras", /^(html2canvas|canvg|dompurify)$/],
];

const chunkFor = (id: string): string | undefined => {
  // Vite's loader for lazy pages is needed from the start.
  if (id.includes("vite/preload-helper")) return "react";
  const pkg = id.split("node_modules/").pop()?.match(/^(@[^/]+\/)?[^/]+/)?.[0];
  if (!id.includes("node_modules/") || !pkg) return undefined;
  return LIBRARY_CHUNKS.find(([, packages]) => packages.test(pkg))?.[0];
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    mode === 'development' &&
    componentTagger(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'pwa-192x192.png', 'pwa-512x512.png'],
      workbox: {
        // Mapbox GL alone is ~2 MB minified, so allow larger chunks to be precached.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,json}'],
        // PDF generation needs a connection anyway; skip ~1 MB of rarely used code on install.
        globIgnores: ['**/pdf-*.js', '**/pdf-extras-*.js', '**/complianceReportPdf-*.js'],
        navigateFallback: '/index.html',
        // Alerts that arrive while the app is closed.
        importScripts: ['push-worker.js'],
        // Keep the brand fonts available offline after the first visit.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        name: 'FarmSync',
        short_name: 'FarmSync',
        description: 'Comprehensive Farm Management Application',
        theme_color: '#11261A',
        background_color: '#F4F5F0',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    // Mapbox GL is a single large library that cannot be split further.
    chunkSizeWarningLimit: 2200,
    rollupOptions: {
      output: {
        manualChunks: chunkFor,
        // Put only what chunkFor names in those files. By default the code they
        // share with the rest of the app moves in too, and then every page has to
        // download the PDF or chart library first.
        onlyExplicitManualChunks: true,
      },
    },
  },
}));
