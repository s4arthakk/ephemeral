/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Keep the Ably Node SDK external to the server bundle so its optional
  // dependencies (got/keyv/etc) aren't bundled.
  serverExternalPackages: ["ably"],
  // Stop `next dev` from generating AGENTS.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
