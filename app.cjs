// Startdatei für Plesk (Phusion Passenger). Passenger lädt mit require(), deshalb CommonJS.
const { existsSync } = require('node:fs'), { join } = require('node:path');
const env = join(__dirname, '.env');
if (existsSync(env)) process.loadEnvFile(env); // Variablen aus Plesk haben Vorrang
import('./server/index.js').then(m => m.start({ passenger: true })).catch(e => { console.error(e); process.exit(1); });
