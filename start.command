#!/bin/zsh
# 더블클릭하면 앱을 빌드된 상태로 열어 준다. 창을 닫으면 종료된다.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || export PATH="$(cd .. && pwd)/.tools/node/bin:$PATH"
command -v node >/dev/null || { echo "Node.js가 필요합니다: https://nodejs.org"; exit 1; }
[ -d dist ] || npm run build
npx vite preview --port 4173 --open
