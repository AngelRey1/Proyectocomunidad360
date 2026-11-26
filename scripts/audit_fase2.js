const fs = require('fs');
const csv = require('csv-parser');

async function readCsv(path) {
  return new Promise((resolve, reject) => {
    const results = [];
    fs.createReadStream(path, { encoding: 'utf8' })
      .pipe(csv({ mapHeaders: ({ header }) => header.replace(/^\ufeff/, '').trim() }))
      .on('data', data => results.push(data))
      .on('end', () => resolve(results))
      .on('error', reject);
  });
}

async function run() {
  const users = await readCsv('data/comunidad_virtual_usuarios.csv');
  const interactions = await readCsv('data/comunidad_virtual_1000_interacciones.csv');

  console.log('=== AUDITORIA FASE 2 ===');

  // 1. Duplicados en Usuarios
  const seenUserId = new Set();
  const dupUserId = [];
  const seenAlias = new Set();
  const dupAlias = [];

  users.forEach(u => {
    if (seenUserId.has(u.id_usuario)) dupUserId.push(u.id_usuario);
    seenUserId.add(u.id_usuario);

    if (seenAlias.has(u.alias)) dupAlias.push(u.alias);
    seenAlias.add(u.alias);
  });

  // 1. Duplicados en Interacciones
  const seenInterId = new Set();
  const dupInterId = [];
  interactions.forEach(i => {
    if (seenInterId.has(i.id_interaccion)) dupInterId.push(i.id_interaccion);
    seenInterId.add(i.id_interaccion);
  });

  console.log(`1. Duplicados Usuarios: id_usuario rep: ${dupUserId.length}, alias rep: ${dupAlias.length}`);
  console.log(`   Duplicados Interacciones: id_interaccion rep: ${dupInterId.length}`);

  // 2. Nulos y vacios
  let reactionsNoText = 0;
  interactions.forEach(i => {
    if (i.tipo === 'reaccion' && (!i.texto || i.texto.trim() === '')) reactionsNoText++;
  });
  console.log(`2. Reacciones sin texto (esperadas nulas): ${reactionsNoText}`);

  // 3. Formatos de fecha en usuarios
  let fechasSlash = 0;
  users.forEach(u => {
    if (u.fecha_ingreso && u.fecha_ingreso.includes('/')) fechasSlash++;
  });
  console.log(`3. Fechas en usuarios con formato DD/MM/YYYY que requieren ISO: ${fechasSlash}`);

  // 4. Consentimiento No
  let consentNoUsers = users.filter(u => u.consentimiento_datos === 'no').length;
  console.log(`4. Usuarios con consentimiento_datos = 'no': ${consentNoUsers}`);

  // 5. Huerfanos
  let validInteractions = 0;
  let orphanInteractions = 0;
  interactions.forEach(i => {
    if (seenUserId.has(i.id_usuario)) validInteractions++;
    else orphanInteractions++;
  });
  console.log(`5. Interacciones válidas: ${validInteractions}, Huérfanas (a cuarentena): ${orphanInteractions}`);
}

run().catch(console.error);
