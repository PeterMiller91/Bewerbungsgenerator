#!/bin/sh
# Nach jedem Git-Pull ausführen: installiert die Pakete und startet die App neu.
set -eu
cd "$(dirname "$0")/.."
ok() { "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || a === 22 && b >= 13 ? 0 : 1)' 2>/dev/null; }

# Plesk legt Node.js unter /opt/plesk/node/<Version>/bin ab, meist ohne PATH-Eintrag. Neueste passende nehmen.
DIR=""
for v in $(ls /opt/plesk/node 2>/dev/null | sort -rn); do
  if ok "/opt/plesk/node/$v/bin/node"; then DIR="/opt/plesk/node/$v/bin"; break; fi
done
if [ -n "$DIR" ]; then PATH="$DIR:$PATH"; export PATH; fi
if ! ok node; then echo "Node.js 22.13 oder neuer fehlt. In Plesk unter Erweiterungen > Node.js Toolkit installieren." >&2; exit 1; fi

echo "Node.js $(node --version)"
npm ci --omit=optional --omit=dev --ignore-scripts --no-audit --no-fund
mkdir -p tmp
touch tmp/restart.txt
echo "Fertig. Die App startet beim nächsten Aufruf neu."
