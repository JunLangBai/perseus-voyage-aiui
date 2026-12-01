import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const captureOutputDir = path.resolve(root, '..', 'output');
const port = Number(process.env.PORT || 8765);
const allowedCaptureExt = new Set(['.png', '.mp4', '.webm']);
const maxUploadBytes = 250 * 1024 * 1024; // 250 MB safety cap

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload));
}

function sanitizeFilename(rawName) {
  const base = path.basename(String(rawName || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const ext = path.extname(base).toLowerCase();
  if (!base || !allowedCaptureExt.has(ext)) {
    return null;
  }
  return base;
}

createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/__capture/status' && request.method === 'GET') {
    sendJson(response, 200, { ok: true, outputDir: captureOutputDir });
    return;
  }

  if (pathname === '/__capture/save' && request.method === 'POST') {
    const safeName = sanitizeFilename(url.searchParams.get('name'));
    if (!safeName) {
      sendJson(response, 400, { ok: false, error: 'Invalid filename or extension (.png/.mp4/.webm only).' });
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    request.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxUploadBytes) {
        aborted = true;
        sendJson(response, 413, { ok: false, error: 'Capture payload too large.' });
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });

    request.on('end', () => {
      if (aborted) return;
      try {
        mkdirSync(captureOutputDir, { recursive: true });
        const targetPath = path.join(captureOutputDir, safeName);
        const buffer = Buffer.concat(chunks);
        writeFileSync(targetPath, buffer);
        console.log(`[capture] saved ${targetPath} (${buffer.length} bytes)`);
        sendJson(response, 200, {
          ok: true,
          filename: safeName,
          path: targetPath,
          bytes: buffer.length,
        });
      } catch (error) {
        sendJson(response, 500, { ok: false, error: error.message || 'Write failed' });
      }
    });

    request.on('error', (error) => {
      if (aborted) return;
      aborted = true;
      sendJson(response, 500, { ok: false, error: error.message || 'Stream error' });
    });
    return;
  }

  const requestedPath = pathname === '/' ? '/preview/' : pathname;
  let filePath = path.resolve(root, `.${requestedPath}`);

  if (!filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    response.writeHead(404).end('Not found');
    return;
  }

  response.writeHead(200, {
    'Cache-Control': 'no-store',
    'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
  });
  createReadStream(filePath).pipe(response);
}).listen(port, '127.0.0.1', () => {
  console.log(`Preview: http://127.0.0.1:${port}/preview/`);
  console.log(`Capture output: ${captureOutputDir}`);
});
