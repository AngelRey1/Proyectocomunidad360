async function ensureAdminSchema(db) {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS administradores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      nombre TEXT NOT NULL,
      rol TEXT DEFAULT 'admin',
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const columnas = await db.execute('PRAGMA table_info(administradores);');
  if (!columnas.rows.some(columna => columna.name === 'usuario')) {
    await db.execute('ALTER TABLE administradores ADD COLUMN usuario TEXT;');
  }

  await db.execute(`
    UPDATE administradores
    SET usuario = lower(trim(substr(email, 1, instr(email, '@') - 1)))
    WHERE (usuario IS NULL OR trim(usuario) = '')
      AND instr(email, '@') > 1;
  `);
  await db.execute(`
    UPDATE administradores
    SET usuario = lower(trim(usuario))
    WHERE usuario IS NOT NULL;
  `);

  const incompletos = await db.execute(`
    SELECT id
    FROM administradores
    WHERE usuario IS NULL OR trim(usuario) = '' OR instr(email, '@') <= 1;
  `);
  if (incompletos.rows.length > 0) {
    throw new Error('Hay administradores sin un usuario válido asociado a su correo.');
  }

  const duplicados = await db.execute(`
    SELECT usuario
    FROM administradores
    GROUP BY usuario
    HAVING COUNT(*) > 1;
  `);
  if (duplicados.rows.length > 0) {
    throw new Error('No se puede crear el índice: hay nombres de usuario duplicados.');
  }

  await db.execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_administradores_usuario
    ON administradores(usuario);
  `);
}

module.exports = { ensureAdminSchema };
