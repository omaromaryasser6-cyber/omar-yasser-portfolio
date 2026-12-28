import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const fromRoot = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Three entry points are built:
 *   index.html        → the public portfolio
 *   admin/index.html  → the admin dashboard, served at <base>/admin/
 *   404.html          → static not-found page served by GitHub Pages (noindex)
 *
 * VITE_BASE lets the same build target both a root domain (custom domain / user site)
 * and a GitHub Pages project site ("/<repo>/"). Keep the trailing slash.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  let base = env.VITE_BASE || '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;

  return {
    base,
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
    },
    build: {
      target: 'es2020',
      cssCodeSplit: true,
      rollupOptions: {
        input: {
          main: fromRoot('index.html'),
          admin: fromRoot('admin/index.html'),
          notFound: fromRoot('404.html'),
        },
      },
    },
  };
});
