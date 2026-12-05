import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow connections from local network IPs (fixes allowedDevOrigins warning)
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;