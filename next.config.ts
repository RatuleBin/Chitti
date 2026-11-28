import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.e2b.app"],
  serverExternalPackages: ["@electric-sql/pglite"],
  ...(process.env.STANDALONE_BUILD === "1" ? { output: "standalone" } : {}),
};

export default nextConfig;
