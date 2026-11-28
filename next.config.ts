import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.e2b.app"],
  serverExternalPackages: ["@electric-sql/pglite"],
  output: "standalone",
};

export default nextConfig;
