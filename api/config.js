// Função serverless da Vercel: responde /api/config (mesma resposta do backend/server.js).
// Localmente este arquivo não é usado.
const { publicConfig } = require("../config/config");

module.exports = (req, res) => {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.end(JSON.stringify(publicConfig()));
};
