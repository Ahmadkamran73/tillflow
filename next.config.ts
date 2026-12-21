import { execSync } from "node:child_process";
import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";
import pkg from "./package.json";

function commitSha() {
  const fromEnv = process.env.GITHUB_SHA ?? process.env.COMMIT_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown"; // host built without git history
  }
}

// The register service worker (src/sw/sw.ts): precaches the build and finishes sending the sale
// outbox in the background. Only built by `next build --webpack`; off in `next dev`.
const withSerwist = withSerwistInit({
  swSrc: "src/sw/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV !== "production",
  reloadOnOnline: false,
});

const isDev = process.env.NODE_ENV !== "production";

// A static policy (no per-request nonce): nonces would make every page render on each request and
// fight the register service worker's page cache. What it locks down: framing, <object>, <base>,
// where forms post and where the browser may connect. Scripts and styles still allow inline code
// because Next injects inline bootstrap scripts; moving to nonces is a later hardening step.
// 'wasm-unsafe-eval': the till checks PINs offline with Argon2 (hash-wasm, WebAssembly); it allows
// compiling WebAssembly only, not eval() of strings.
// connect-src: this app, and the till's local print bridge on the same machine (loopback only).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' http://127.0.0.1:* http://localhost:*${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // usb: the register prints receipts over WebUSB. Everything else sensitive is off.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(self)",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev
    ? []
    : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  // Do not advertise the framework in every response.
  poweredByHeader: false,
  // `next dev` runs Turbopack, which ignores the webpack-only Serwist plugin; say so explicitly.
  turbopack: {},
  // Hostinger's build box reports 63 CPUs but caps the account's threads, so the default worker
  // pool died with "OS can't spawn worker thread" while collecting page data. Keep it small.
  experimental: { cpus: 2 },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
  // Loaded at runtime from node_modules, not bundled (pg and pino are external by default).
  serverExternalPackages: ["pg-boss", "@react-pdf/renderer"],
  // pdfkit loads its standard fonts with a runtime require of the .cjs files, which file tracing
  // does not see (it only finds the .mjs ones), so the PDF export failed on the deployed host with
  // "Cannot find module .../pdfkit/js/standard-fonts/Helvetica.cjs".
  outputFileTracingIncludes: {
    "/o/\\[orgId\\]/reports/\\[report\\]/export": [
      "./node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/**/*",
      "./node_modules/pdfkit/js/**/*",
    ],
    // The invoice PDF (owner download) and the billing jobs use the same PDF library.
    "/o/\\[orgId\\]/billing/invoices/\\[invoiceId\\]/pdf": [
      "./node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/**/*",
      "./node_modules/pdfkit/js/**/*",
    ],
  },
  // Off on Hostinger, so maps are never served. CI sets SOURCE_MAPS=true in the source-maps
  // workflow to keep a private copy per commit (docs/DEPLOY.md "Reading a browser stack trace").
  productionBrowserSourceMaps: process.env.SOURCE_MAPS === "true",
  // Inlined at build time; read by /api/health.
  env: {
    APP_VERSION: pkg.version,
    APP_COMMIT: commitSha(),
  },
};

export default withSerwist(nextConfig);
