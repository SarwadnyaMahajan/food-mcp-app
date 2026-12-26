import type { NextConfig } from "next";

// Next.js needs inline scripts, so this cannot stop every injected script. It does stop pages from loading or sending anything elsewhere.
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "media-src 'self' blob: data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // The Attack Lab moved into the docs. Old links still work.
  async redirects() {
    return [{ source: "/attack-lab", destination: "/docs/attack-lab", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Content-Security-Policy", value: csp },
          { key: "Permissions-Policy", value: "microphone=(self), geolocation=(self), camera=(), payment=()" },
        ],
      },
    ];
  },
};

export default config;
