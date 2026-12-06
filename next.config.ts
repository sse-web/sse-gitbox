import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
    ],
  },
  outputFileTracingIncludes: {
    "/api/endpoints": ["./src/app/api/**/route.ts"],
  },
};

export default nextConfig;
