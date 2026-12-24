#!/bin/sh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js nao encontrado. Instale em https://nodejs.org e tente de novo."
  exit 1
fi
echo "Abrindo PARTICLE MOTION em http://localhost:3000 ..."
(xdg-open http://localhost:3000 >/dev/null 2>&1 || open http://localhost:3000 >/dev/null 2>&1) &
node backend/server.js
