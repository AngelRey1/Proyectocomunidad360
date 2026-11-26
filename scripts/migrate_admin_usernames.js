require('dotenv').config();
const turso = require('../src/db/turso');
const { ensureAdminSchema } = require('../src/db/admin-schema');

async function migrate() {
  await ensureAdminSchema(turso);
  const resultado = await turso.execute('SELECT COUNT(*) AS total FROM administradores;');
  console.log(`Migración completada. Administradores con usuario: ${resultado.rows[0].total}.`);
}

migrate().catch(error => {
  console.error('Error al migrar usuarios administradores:', error.message);
  process.exitCode = 1;
});
