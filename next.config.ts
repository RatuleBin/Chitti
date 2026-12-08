import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.e2b.app"],
  serverExternalPackages: ["@electric-sql/pglite"],
  ...(process.env.STANDALONE_BUILD === "1" ? { output: "standalone" } : {}),
  async redirects() {
    return [
      // Remote support moved into the video call (share screen / take control from inside the room).
      { source: "/support", destination: "/call", permanent: false },
    ];
  },
};

export default nextConfig;
