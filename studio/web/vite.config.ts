import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, Plugin } from 'vite';

const REMOTION_SRC = path.resolve(__dirname, '../../remotion/src');
const REMOTION_FONTS = path.resolve(__dirname, '../../remotion/public/fonts');
const REPO_ROOT = path.resolve(__dirname, '../..');

function readRuntimeSession(): { port: number; token: string } {
  const dataDir = path.resolve(REPO_ROOT, process.env.DATA_DIR || 'data');
  const sessionPath = path.join(dataDir, '.runtime', 'session.json');
  if (fs.existsSync(sessionPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(sessionPath, 'utf8')) as {
        port?: number;
        token?: string;
      };
      if (parsed.port && parsed.token) {
        return { port: parsed.port, token: parsed.token };
      }
    } catch {
      // ignore transient read error while server writes
    }
  }
  return { port: Number(process.env.PORT || 3333), token: '' };
}

function localFontsPlugin(): Plugin {
  return {
    name: 'studio-local-fonts',
    configureServer(server) {
      server.middlewares.use('/fonts', (req, res, next) => {
        const cleanName = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        if (!cleanName || cleanName.includes('..')) {
          next();
          return;
        }
        const filePath = path.join(REMOTION_FONTS, cleanName);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'font/woff2');
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localFontsPlugin()],
  resolve: {
    alias: {
      '@remotion-src': REMOTION_SRC,
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.PORT || 3333}`,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            const { token } = readRuntimeSession();
            if (token && !proxyReq.getHeader('authorization')) {
              proxyReq.setHeader('Authorization', `Bearer ${token}`);
            }
          });
        },
      },
    },
  },
});
