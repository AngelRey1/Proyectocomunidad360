require('dotenv').config();
const bcrypt = require('bcryptjs');
const turso = require('../src/db/turso');
const { ensureAdminSchema } = require('../src/db/admin-schema');

async function seedAdmin() {
  console.log('=====================================================');
  console.log('🔐 INICIALIZACIÓN DE ADMINISTRADOR - COMMUNITY 360');
  console.log('=====================================================\n');

  await ensureAdminSchema(turso);

  const emailAdmin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const usuarioAdmin = process.env.ADMIN_USERNAME?.trim().toLowerCase() || emailAdmin?.split('@')[0];
  const passwordPlano = process.env.ADMIN_PASSWORD;
  const nombreAdmin = process.env.ADMIN_NAME?.trim();
  const rolAdmin = process.env.ADMIN_ROLE?.trim() || 'admin';
  if (!emailAdmin || !usuarioAdmin || !passwordPlano || !nombreAdmin) {
    throw new Error('Configura ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD y ADMIN_NAME en el entorno.');
  }

  const passwordHash = await bcrypt.hash(passwordPlano, 10);
  await turso.execute({
    sql: `INSERT INTO administradores (usuario, email, password_hash, nombre, rol)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(email) DO UPDATE SET
            usuario = excluded.usuario,
            password_hash = excluded.password_hash,
            nombre = excluded.nombre,
            rol = excluded.rol;`,
    args: [usuarioAdmin, emailAdmin, passwordHash, nombreAdmin, rolAdmin]
  });

  console.log(`Administrador '${usuarioAdmin}' configurado en Turso con contraseña hasheada.`);
}

seedAdmin().catch(console.error);
