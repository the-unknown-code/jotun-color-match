import { defineConfig, loadEnv, type Plugin } from 'vite';

// Dev only: serve api/ranking.ts so the ranking works under `npm run dev` (Vercel runs it in production).
const api = (): Plugin => ({
  name: 'local-api',
  configureServer(server) {
    // event board pages, as vercel.json rewrites them
    server.middlewares.use((req, _res, next) => { const u = req.url?.split('?')[0]; if (u === '/ranking' || u === '/ranking/') req.url = '/ranking.html'; next(); });
    server.middlewares.use(async (req, res, next) => {
      const m = req.url?.match(/^\/api\/(ranking)(\?|$)/); if (!m) return next();
      const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
      const handler = req.method === 'POST' ? mod.POST : req.method === 'PUT' ? mod.PUT : mod.GET;
      const r: Response = await handler(new Request('http://local' + req.originalUrl, { method: req.method, headers: { 'content-type': 'application/json', 'x-admin': String(req.headers['x-admin'] ?? '') }, body: req.method !== 'GET' ? Buffer.concat(chunks) : undefined }));
      res.statusCode = r.status; res.setHeader('content-type', 'application/json'); res.end(await r.text());
    });
  },
});

export default defineConfig(({ mode }) => {
  // Dev: make .env.local (e.g. from `vercel env pull`) visible to api/ranking.ts
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ['KV_', 'UPSTASH_', 'ADMIN_']))) process.env[k] ??= v;
  return {
  // og:image needs an absolute URL: Vercel provides the production domain at build time
  plugins: [api(), { name: 'site-url', transformIndexHtml: (h: string) => h.split('__SITE__').join(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') }],
  server: { host: true, port: 5173 }, // reachable from phones on the same Wi-Fi
  preview: { host: true, port: 4173 },
  build: {
    rollupOptions: { input: { main: 'index.html', ranking: 'ranking.html'} },
    target: 'es2020',
    assetsInlineLimit: 0, // keep the logo images as cached files
    chunkSizeWarningLimit: 700, // three.js
  },
};
});
