# PARTICLE MOTION

Site com fundo preto e milhares de partículas douradas (Three.js/WebGL) que flutuam, reagem ao mouse/toque e formam qualquer texto digitado.

- Física e desenho rodam **no navegador**. Sem banco de dados, sem login, sem painel.
- Backend em Node.js **sem dependências** (só serve os arquivos e as configurações).
- Three.js é carregado por CDN: na primeira abertura o navegador precisa de internet.

## Estrutura

```
particle-motion/
├── frontend/          index.html, style.css, script.js
├── backend/           server.js  (servidor local)
├── config/            config.js  (DOMAIN, nome, porta, nº de partículas)
├── api/               config.js  (mesma rota /api/config, para a Vercel)
├── package.json
├── vercel.json        pronto para Vercel
├── render.yaml        pronto para Render
├── .gitignore
└── README.md
```

## Como executar

> ⚠️ **Não abra o `frontend/index.html` direto com dois cliques** (arquivo `file://`): o navegador bloqueia os módulos e o site fica preto. O jeito certo é rodar o servidor abaixo e abrir **http://localhost:3000**. Também precisa de internet na primeira abertura (o Three.js vem de CDN).

### Jeito mais fácil no PC

- **Windows:** instale o Node.js LTS (https://nodejs.org), depois dê dois cliques em **`abrir-no-pc.bat`** — ele sobe o servidor e abre o navegador sozinho.
- **Linux/Mac:** rode `./abrir-no-pc.sh` no terminal.

### Windows (Visual Studio Code)

1. Instale o Node.js LTS (https://nodejs.org) e o Visual Studio Code.
2. No VS Code: **Arquivo > Abrir Pasta...** e escolha `particle-motion`.
3. Abra o terminal integrado (**Ctrl + '**) e rode:

```bash
node -v
npm start
```

(Não há dependências, então `npm install` não é necessário. Se rodar, não faz mal.)

4. Abra **http://localhost:3000** no navegador.

Para recarregar o servidor automaticamente ao editar o backend: `npm run dev`.

### Android (Termux)

```bash
pkg update && pkg upgrade -y
pkg install nodejs -y
cd particle-motion        # entre na pasta onde extraiu o projeto
npm start
```

Depois abra **http://localhost:3000** no navegador do celular (Chrome recomendado).

Dica: se o projeto estiver no armazenamento do celular, rode antes `termux-setup-storage` e entre em `~/storage/downloads/particle-motion`.

### Testar do celular com o servidor no PC

Rode `npm start` no PC. O terminal mostra uma linha `Na rede: http://192.168.x.x:3000`. Abra esse endereço no celular (mesmo Wi-Fi).

## Checklist de teste

- A nuvem dourada se move sozinha ao abrir.
- Digite: as partículas formam o texto letra por letra, sem precisar enviar.
- O texto continua "respirando" depois de formado.
- Apague ou troque o texto: as partículas se reorganizam na hora.
- Botão ✕ limpa o campo e devolve as partículas à nuvem.
- Mouse (ou dedo na tela) afasta as partículas.
- Atalho de teste: `http://localhost:3000/?t=Olá` já forma o texto.

## Configuração (domínio, nome, partículas)

Tudo fica em **`config/config.js`**:

```js
const DOMAIN = "localhost";   // <-- troque pelo seu domínio depois
```

Também dá para definir variáveis de ambiente (têm prioridade e não exigem editar código): `DOMAIN`, `PROJECT_NAME`, `HOSTING`, `PORT`, `PARTICLES_DESKTOP`, `PARTICLES_MOBILE`.

Celular lento? Diminua `PARTICLES_MOBILE` (ex.: 8000). O site também reduz a resolução sozinho se detectar poucos quadros por segundo.

## Publicação futura (não feita agora)

O projeto já vem preparado, nada foi publicado.

- **Vercel**: importe o repositório. O `vercel.json` serve a pasta `frontend` e o `api/config.js` responde `/api/config`. Defina `DOMAIN` em *Environment Variables* e adicione seu domínio em *Settings > Domains*.
- **Render**: crie um *Web Service* (o `render.yaml` já tem tudo: `npm start`, health check `/healthz`, plano free). Troque a variável `DOMAIN` no painel e adicione o domínio em *Custom Domains*.
- **Outros** (Railway, Fly.io, VPS...): `npm start` com a variável `PORT` definida pela plataforma.

Para trocar de domínio depois, basta mudar `DOMAIN` (config ou variável de ambiente) e reiniciar. Não precisa reconstruir nada.

## Publicar no Netlify

O projeto inclui `netlify.toml` e uma Netlify Function para manter a rota `/api/config`.

1. Envie a pasta `particle-motion` para um repositório Git (GitHub, por exemplo) ou faça o deploy manual do conteúdo pelo painel do Netlify.
2. No Netlify, escolha **Add new project** e importe o repositório.
3. A configuração já está no `netlify.toml`:
   - **Publish directory:** `frontend`
   - **Functions directory:** `netlify/functions`
4. Faça o deploy. A página será servida pelo Front-end e `/api/config` será atendida pela Function.
5. Depois que o site estiver publicado, teste `https://SEU-SITE.netlify.app/api/config`. Deve aparecer um JSON com `hosting: "netlify"`.

### Importante sobre o Backend

O `backend/server.js` continua sendo o servidor Node.js para executar localmente com `npm start` no Termux ou VS Code. No Netlify, ele não fica rodando como um servidor permanente: a rota de configuração é executada pela Netlify Function em `netlify/functions/config.js`.

Este projeto não usa banco de dados nem precisa manter um processo Node.js ativo em produção.

Se adicionar um domínio próprio, você pode defini-lo em **Site configuration > Environment variables**, criando `DOMAIN` com o domínio sem `https://` (por exemplo, `meusite.com`). Depois faça um novo deploy.

## Problemas comuns

- **Tela preta sem partículas**: sem internet, o Three.js (CDN) não carrega. Conecte-se e recarregue.
- **"Porta ocupada"**: o servidor tenta 3001, 3002... sozinho. Veja a porta no terminal.
- **Celular lento ou aquecendo**: reduza `PARTICLES_MOBILE` em `config/config.js`.
- **Mensagem de WebGL**: atualize o navegador e ative a aceleração de hardware.

## Novidades (versão melhorada)

- **5 cores de partículas**: dourado, roxo, vermelho, azul e verde (bolinhas no canto superior direito). Trocar de cor dá uma mini-explosão.
- **Textos rápidos**: botões ZUKI, SATANO, FELIZ NATAL, 2027 e 🎲 Surpreende-me (frase aleatória).
- **Modo demonstração**: se ninguém mexer por 5 segundos, o site forma frases sozinho, trocando a cada 4,5s. Para ao digitar ou tocar num botão.
- **📸 Baixar imagem**: salva um PNG do que está na tela.
- **🔗 Copiar link**: copia o link já com o texto e a cor atuais (ex.: `?t=ZUKI&tema=purple`), para mandar para alguém abrir igualzinho.
- **⛶ Tela cheia**.
- **Clique duplo** (ou toque duplo): explode as partículas e forma o texto de novo.
- Favicon de partículas e meta tags de compartilhamento (Open Graph).
