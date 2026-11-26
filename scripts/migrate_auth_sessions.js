require('dotenv').config();
const turso = require('../src/db/turso');
const { ensureAuthSessionSchema } = require('../src/db/auth-session');

ensureAuthSessionSchema(turso)
  .then(() => {
    console.log('Esquema de revocación de sesiones preparado correctamente.');
    return turso.close();
  })
  .catch(async error => {
    console.error('Error preparando el esquema de revocación:', error);
    await turso.close();
    process.exitCode = 1;
  });
