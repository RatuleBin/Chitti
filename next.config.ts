import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.e2b.app"],
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    // Next.js copies (clones) the body of every non-GET request before a route handler sees it, and
    // stops copying after 10 MB by default — the handler then receives a truncated body with only a
    // console warning. The recorder uploads clips in parts of 12 MB (see RecorderStudio), so the
    // limit has to be above that. Keep it in step with `client_max_body_size 20m` in Nginx.
    proxyClientMaxBodySize: "20mb",
  },
  ...(process.env.STANDALONE_BUILD === "1" ? { output: "standalone" } : {}),
  async redirects() {
    return [
      // Remote support moved into the video call (share screen / take control from inside the room).
      { source: "/support", destination: "/call", permanent: false },
    ];
  },
};

export default nextConfig;
