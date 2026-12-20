import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@tripbar/shared", "@tripbar/stellar-client"],
  outputFileTracingIncludes: {
    "/*": ["../../deployments/testnet.json"],
  },
};

export default nextConfig;
