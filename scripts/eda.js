const fs = require('fs');
const csv = require('csv-parser');

async function analyzeCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath, { encoding: 'utf8' })
      .pipe(csv({
        mapHeaders: ({ header }) => header.replace(/^\ufeff/, '').trim()
      }))
      .on('data', (data) => rows.push(data))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

async function run() {
  const usuarios = await analyzeCsv('data/comunidad_virtual_usuarios.csv');
  const interacciones = await analyzeCsv('data/comunidad_virtual_1000_interacciones.csv');

  console.log(`=== USUARIOS (Total filas: ${usuarios.length}) ===`);
  const userColumns = Object.keys(usuarios[0] || {});
  console.log('Columnas:', userColumns);

  const userNulls = {};
  userColumns.forEach(c => userNulls[c] = 0);
  let consentimientoSi = 0;
  let consentimientoNo = 0;
  const userMap = new Map();

  usuarios.forEach(u => {
    userMap.set(u.id_usuario, u);
    if (u.consentimiento_datos === 'si') consentimientoSi++;
    if (u.consentimiento_datos === 'no') consentimientoNo++;
    userColumns.forEach(c => {
      if (u[c] === undefined || u[c] === null || u[c].trim() === '') {
        userNulls[c]++;
      }
    });
  });
  console.log('Nulos en usuarios:', userNulls);
  console.log(`Consentimiento: Sí = ${consentimientoSi}, No = ${consentimientoNo}`);

  console.log(`\n=== INTERACCIONES (Total filas: ${interacciones.length}) ===`);
  const interColumns = Object.keys(interacciones[0] || {});
  console.log('Columnas:', interColumns);

  const interNulls = {};
  interColumns.forEach(c => interNulls[c] = 0);
  let huerfanos = 0;
  let validas = 0;
  const huerfanosList = [];
  const tiposInteraccion = {};
  const canales = {};
  let multivaluadosEjemplos = [];

  interacciones.forEach(i => {
    tiposInteraccion[i.tipo] = (tiposInteraccion[i.tipo] || 0) + 1;
    canales[i.canal] = (canales[i.canal] || 0) + 1;

    interColumns.forEach(c => {
      if (i[c] === undefined || i[c] === null || i[c].trim() === '') {
        interNulls[c]++;
      }
    });

    if (!userMap.has(i.id_usuario)) {
      huerfanos++;
      if (huerfanosList.length < 5) huerfanosList.push({ id_interaccion: i.id_interaccion, id_usuario: i.id_usuario });
    } else {
      validas++;
    }

    if (i.etiquetas && i.etiquetas.includes('|') && multivaluadosEjemplos.length < 3) {
      multivaluadosEjemplos.push(i.etiquetas);
    }
  });

  console.log('Nulos en interacciones:', interNulls);
  console.log(`Interacciones válidas (id_usuario existe en padrón): ${validas}`);
  console.log(`Interacciones huérfanas (id_usuario NO existe): ${huerfanos}`);
  console.log('Muestra huérfanos:', huerfanosList);
  console.log('Tipos de interacción:', tiposInteraccion);
  console.log('Canales:', canales);
  console.log('Ejemplos de etiquetas multivaluadas:', multivaluadosEjemplos);
}

run().catch(console.error);
