// Entrega 18: Webull real según la doc oficial (velas en lotes de 20, contratos por fecha exacta, 403 de suscripción),
// diagnóstico paso a paso (GET /mercado/diagnostico), noticias de Webull con respaldo + todo lo de la entrega 17 (mapa y
// recomendaciones que SÍ salen con Alpaca o Webull)
// aunque el broker no mande cotizaciones de opciones. Copia los archivos de la carpeta archivos/ a tu proyecto, PERO:
//   - solo reemplaza un archivo si está como en el zip que me mandaste (o como lo dejaron mis zips 15, 16 o 17);
//   - si un compañero lo cambió después, NO lo toca: deja la versión nueva al lado como <archivo>.nuevo y te avisa.
//   node aplicar-18.mjs            → solo revisa (no cambia nada)
//   node aplicar-18.mjs --aplicar  → aplica
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const APLICAR = process.argv.includes('--aplicar');
const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = process.cwd();
if (!fs.existsSync(path.join(raiz, 'package.json')) || !fs.existsSync(path.join(raiz, 'pwa'))) {
  console.error('Corre este script desde la RAÍZ del proyecto (donde están package.json y pwa/).'); process.exit(1);
}
if (!fs.existsSync(path.join(aqui, 'archivos', 'manifiesto.json'))) {
  console.error('Falta la carpeta archivos\\ junto a este script. Descomprime TODO el zip en la raíz del proyecto:');
  console.error('  Expand-Archive -Force -Path "$HOME\\Downloads\\18-webull-real-y-diagnostico.zip" -DestinationPath .');
  process.exit(1);
}
const manifiesto = JSON.parse(fs.readFileSync(path.join(aqui, 'archivos', 'manifiesto.json'), 'utf8'));
const huella = (buf) => crypto.createHash('sha256').update(buf.toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
const aCRLF = (t) => t.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');

let cambios = 0; const avisos = [];
console.log(APLICAR ? '\n=== APLICANDO ===' : '\n=== REVISIÓN (no se cambió nada; agrega --aplicar) ===');
for (const m of manifiesto) {
  const destino = path.join(raiz, ...m.ruta.split('/'));
  const nuevo = fs.readFileSync(path.join(aqui, 'archivos', ...m.ruta.split('/')), 'utf8');
  const existe = fs.existsSync(destino);
  const actual = existe ? huella(fs.readFileSync(destino)) : null;
  if (actual === m.nuevo) { console.log(`= ${m.ruta}: ya estaba`); continue; }
  if (!existe || m.conocidos.includes(actual)) {
    if (APLICAR) { fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.writeFileSync(destino, aCRLF(nuevo), 'utf8'); }
    console.log(`${APLICAR ? '✔' : '•'} ${m.ruta}${existe ? '' : ' (nuevo)'}`); cambios++;
  } else {
    if (APLICAR) fs.writeFileSync(`${destino}.nuevo`, aCRLF(nuevo), 'utf8');
    avisos.push(`${m.ruta}: alguien lo cambió después del zip que me mandaste; NO se tocó.${APLICAR ? ` La versión nueva quedó en ${m.ruta}.nuevo.` : ''} Mándame ese archivo y lo junto.`);
  }
}
avisos.forEach((a) => console.log('⚠ ' + a));
console.log(cambios || avisos.length ? '' : 'Nada que cambiar.');
if (APLICAR) console.log('Listo. Reinicia el backend (npm run dev en la raíz) y la PWA (npm run dev en pwa).');
