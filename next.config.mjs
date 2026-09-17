/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Keep the Ably Node SDK external to the server bundle so webpack
    // doesn't try to bundle its optional deps (got/keyv/etc).
    serverComponentsExternalPackages: ["ably"],
  },
};

export default nextConfig;
