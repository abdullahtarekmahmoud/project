import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleAiSettingsRoutes } from './ai-settings.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function resolveAuditClientId(req) {
  const hdr = req.headers?.['x-client-id'];
  if (typeof hdr === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(hdr.trim())) {
    return `cid:${hdr.trim()}`;
  }
  return `ip:${req.socket?.remoteAddress || '127.0.0.1'}`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const lowerPathname = pathname.toLowerCase();

  if (await handleAiSettingsRoutes({
    req, res, method: req.method, lowerPathname, sendJson, readJsonBody, resolveAuditClientId, url
  })) return;

  if (req.method === 'GET' && lowerPathname === '/api/config') {
    sendJson(res, 200, { brand: 'Fresnel' });
    return;
  }

  if (req.method === 'GET' && lowerPathname === '/api/auth/status') {
    sendJson(res, 200, { configured: false, connected: false, user: null });
    return;
  }

  // Static files
  let filePath = path.join(ROOT_DIR, 'dist', 'fresnel', 'browser', pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(filePath)) {
    filePath = path.join(ROOT_DIR, 'public', pathname === '/' ? 'index.html' : pathname);
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
    return;
  }
  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: { message: 'Not found' } });
    return;
  }
  // SPA fallback
  const index = path.join(ROOT_DIR, 'dist', 'fresnel', 'browser', 'index.html');
  const publicIndex = path.join(ROOT_DIR, 'public', 'index.html');
  const spa = fs.existsSync(index) ? index : publicIndex;
  if (fs.existsSync(spa)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(spa).pipe(res);
    return;
  }
  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`Fresnel listening on http://${HOST}:${PORT}`);
});
