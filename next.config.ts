import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongodb"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "cdn.discordapp.com" },
    ],
  },
  outputFileTracingIncludes: {
    "/api/endpoints": ["./src/app/api/**/route.ts"],
  },
};

export default nextConfig;
