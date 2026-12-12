/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@pilotohub/shared'],
  poweredByHeader: false,
  reactStrictMode: true,
  // permite rodar uma 2a instância/build sem corromper o .next do servidor de dev em uso
  distDir: process.env.NEXT_DIST_DIR || '.next',
};
export default nextConfig;
