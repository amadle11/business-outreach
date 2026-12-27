/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["imapflow", "nodemailer", "@libsql/client"],
  // Old addresses people may have saved.
  redirects: async () => [
    { source: "/pipeline", destination: "/leads", permanent: false },
    ...["/batch", "/calls", "/review", "/tracker"].map((source) => ({ source, destination: "/", permanent: false })),
    // The demos are plain files in public/.
    ...["/demo/systems", "/demo/automations", "/demo/reviews", "/offer"].map((source) => ({ source, destination: `${source}/index.html`, permanent: false })),
  ],
};
export default nextConfig;
