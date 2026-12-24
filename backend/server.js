"use strict";

/**
 * Servidor simples do PARTICLE MOTION (sem dependências externas).
 *  - Serve os arquivos da pasta /frontend
 *  - GET /api/config  -> configurações públicas (nome, domínio, partículas)
 *  - GET /healthz     -> verificação de saúde (útil em hospedagens)
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const config = require("../config/config");

const FRONTEND_DIR = path.resolve(__dirname, "..", "frontend");
const IS_PROD = process.env.NODE_ENV === "production";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function sendText(res, status, text, extra = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    ...SECURITY_HEADERS,
    ...extra,
  });
  res.end(text);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
    ...SECURITY_HEADERS,
  });
  res.end(body);
}

function serveFile(req, res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendText(res, 404, "Não encontrado");

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      // Em desenvolvimento nunca guarda cache, para você ver as mudanças na hora.
      "Cache-Control": IS_PROD && ext !== ".html" ? "public, max-age=3600" : "no-cache",
      ...SECURITY_HEADERS,
    });

    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendText(res, 405, "Método não permitido", { Allow: "GET, HEAD" });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return sendText(res, 400, "Requisição inválida");
  }
  if (pathname.includes("\0")) return sendText(res, 400, "Requisição inválida");

  if (pathname === "/api/config") return sendJson(res, 200, config.publicConfig());
  if (pathname === "/healthz") return sendJson(res, 200, { ok: true });

  const relative = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(FRONTEND_DIR, path.normalize(relative));

  // Impede sair da pasta /frontend (ex.: /../config/config.js)
  if (filePath !== FRONTEND_DIR && !filePath.startsWith(FRONTEND_DIR + path.sep)) {
    return sendText(res, 403, "Acesso negado");
  }

  serveFile(req, res, filePath);
});

function lanAddresses() {
  const list = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal) list.push(a.address);
    }
  }
  return list;
}

function listen(port, retriesLeft) {
  server.once("error", (err) => {
    if (err.code === "EADDRINUSE" && retriesLeft > 0 && !process.env.PORT) {
      console.log(`Porta ${port} ocupada, tentando ${port + 1}...`);
      listen(port + 1, retriesLeft - 1);
    } else {
      console.error("Não foi possível iniciar o servidor:", err.message);
      process.exit(1);
    }
  });

  server.listen(port, config.host, () => {
    server.removeAllListeners("error");
    console.log(`\n  ${config.projectName} rodando!\n`);
    console.log(`  Local:    http://localhost:${port}`);
    for (const ip of lanAddresses()) console.log(`  Na rede:  http://${ip}:${port}`);
    if (config.domain !== "localhost") console.log(`  Domínio:  ${config.publicUrl(port)}`);
    console.log("\n  Pressione Ctrl+C para parar.\n");
  });
}

listen(config.port, 10);
