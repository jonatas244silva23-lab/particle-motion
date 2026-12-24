/**
 * PARTICLE MOTION — configuração central
 * ------------------------------------------------------------------
 * Para publicar depois, basta editar os valores abaixo (ou definir
 * variáveis de ambiente com o mesmo nome no servidor de hospedagem).
 * As variáveis de ambiente têm prioridade sobre os valores deste arquivo.
 * Nada aqui exige reconstruir o projeto.
 */

// >>> TROQUE AQUI quando tiver um domínio, ex.: "meusite.com" <<<
const DOMAIN = "localhost";

// Nome exibido no topo da página e na aba do navegador.
const PROJECT_NAME = "PARTICLE MOTION";

// Informativo: "local", "vercel", "render" ou outro.
const HOSTING = "local";

// Porta usada localmente (hospedagens definem PORT sozinhas).
const PORT = 3000;

// Quantidade de partículas. Reduza se o celular ficar lento.
const PARTICLES_DESKTOP = 28000;
const PARTICLES_MOBILE = 12000;

// ------------------------------------------------------------------
// A partir daqui não precisa mexer.
// ------------------------------------------------------------------
const env = process.env;

function toInt(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const config = {
  domain: env.DOMAIN || DOMAIN,
  projectName: env.PROJECT_NAME || PROJECT_NAME,
  hosting: env.HOSTING || HOSTING,
  port: toInt(env.PORT, PORT),
  host: env.HOST || "0.0.0.0",
  particles: {
    desktop: toInt(env.PARTICLES_DESKTOP, PARTICLES_DESKTOP),
    mobile: toInt(env.PARTICLES_MOBILE, PARTICLES_MOBILE),
  },
};

/** URL pública do site (http local ou https no domínio configurado). */
function publicUrl(port = config.port) {
  return config.domain === "localhost"
    ? `http://localhost:${port}`
    : `https://${config.domain}`;
}

/** Parte da configuração que o navegador pode ler (/api/config). */
function publicConfig() {
  return {
    projectName: config.projectName,
    domain: config.domain,
    hosting: config.hosting,
    url: publicUrl(),
    particles: config.particles,
  };
}

module.exports = { ...config, publicUrl, publicConfig };
