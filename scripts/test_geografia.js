const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const csv = require('csv-parser');
const { resolverCoordenadas } = require('../src/utils/geografia');

async function verificarResolucionGeografica() {
  assert.deepEqual(resolverCoordenadas('Lima', 'Perú'), {
    ciudad: 'Lima',
    pais: 'Perú',
    lat: -12.0464,
    lng: -77.0428
  });
  assert.equal(resolverCoordenadas('Lima').pais, 'Perú');
  assert.equal(resolverCoordenadas('Madrid', 'España').lat, 40.4168);
  assert.equal(resolverCoordenadas('Buenos Aires', 'Argentina').lng, -58.3816);
  assert.equal(resolverCoordenadas('Bogota', 'Colombia').ciudad, 'Bogotá');
  assert.equal(resolverCoordenadas('Mérida', 'Mexico').pais, 'México');
  assert.equal(resolverCoordenadas('Lima', 'México'), null);
  assert.equal(resolverCoordenadas('Ciudad desconocida', 'Perú'), null);

  const ubicaciones = new Set();
  await new Promise((resolve, reject) => {
    fs.createReadStream(path.join(__dirname, '..', 'data', 'comunidad_virtual_1000_interacciones.csv'))
      .pipe(csv())
      .on('data', row => {
        if (row.ciudad && row.pais) ubicaciones.add(JSON.stringify([row.ciudad, row.pais]));
      })
      .on('end', resolve)
      .on('error', reject);
  });

  for (const ubicacion of ubicaciones) {
    const [ciudad, pais] = JSON.parse(ubicacion);
    assert.ok(resolverCoordenadas(ciudad, pais), `Faltan coordenadas para ${ciudad}, ${pais}`);
  }
}

verificarResolucionGeografica()
  .then(() => console.log('Resolución de ubicaciones: pruebas correctas.'))
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
