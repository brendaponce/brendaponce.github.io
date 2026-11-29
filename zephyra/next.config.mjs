/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // GitHub Pages only serves static files, so the whole site is exported as plain HTML/JS.
  // brendaponce.github.io is a "user site" (served from the root), so no basePath is needed.
  output: "export",
  trailingSlash: true, // /admin/ → admin/index.html, which Pages serves reliably
  images: { unoptimized: true },
};
export default nextConfig;
