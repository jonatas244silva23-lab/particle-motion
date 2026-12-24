"use strict";

// Netlify Function: fornece as configurações públicas usadas pelo Front-end.
const { publicConfig } = require("../../config/config");

exports.handler = async () => {
  const data = publicConfig();
  const deployedUrl = process.env.URL || process.env.DEPLOY_PRIME_URL;

  // Em produção, usa automaticamente o endereço fornecido pelo Netlify.
  // A variável DOMAIN (se definida) permite substituir pelo domínio próprio.
  if (process.env.DOMAIN) {
    const customDomain = process.env.DOMAIN.replace(/^https?:\/\//, "").replace(/\/$/, "");
    data.domain = customDomain;
    data.url = `https://${customDomain}`;
  } else if (deployedUrl) {
    try {
      const parsed = new URL(deployedUrl);
      data.domain = parsed.hostname;
      data.url = parsed.origin;
    } catch {
      // Mantém os valores padrão se a URL da plataforma não for válida.
    }
  }

  data.hosting = "netlify";

  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-cache"
    },
    body: JSON.stringify(data)
  };
};
