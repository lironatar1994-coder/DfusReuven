import type { NextConfig } from "next";

const basePath = process.env.NEXT_BASE_PATH || "";

const nextConfig: NextConfig = {
  basePath,
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  /* `experimental.serverActions.bodySizeLimit: "30mb"` sat here, commented
     "Quote requests may carry print-ready PDF/AI artwork." It did nothing.
     bodySizeLimit applies only to Server Actions, and there is not one
     `"use server"` in this codebase — artwork goes through a route handler.
     The real ceiling on an upload is nginx's `client_max_body_size 30m` in
     both deploy scripts, plus the route's own 25MB-per-file check. Removed
     because a config line that implies a capability nobody wired is worse
     than no line: the next person raises this number and wonders why the
     413 does not move. */
  async headers() {
    return [
      {
        source: "/images/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        /* Baseline security headers on every route.

           These are here for two reasons at once. They are the right thing for
           a site that accepts customer artwork and phone numbers through a
           form, and HTTPS-with-clean-headers is also part of what a crawler
           reads as a maintained site. Nothing here is speculative:

           - HSTS: both deploy scripts terminate TLS at nginx, so the site is
             already HTTPS-only; this stops the first request of a session from
             going out in the clear. Browsers ignore it over plain HTTP, so it
             is inert in local dev.
           - nosniff: the quote route serves customer-uploaded files back to
             the admin. Content-type sniffing on attacker-supplied content is
             exactly the case this header exists for.
           - frame-ancestors 'none': nothing on this site is meant to be
             embedded, and the admin inbox least of all. Sent as CSP rather
             than X-Frame-Options because CSP is what current browsers act on.
           - Referrer-Policy: a visitor arriving from a search result should
             not leak the full referring URL onward.
           - Permissions-Policy: the site asks for no camera, microphone or
             geolocation, so it says so. */
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
