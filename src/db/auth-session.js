async function ensureAuthSessionSchema(db) {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS jwt_revocations (
      jti TEXT PRIMARY KEY NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_jwt_revocations_expires_at
    ON jwt_revocations(expires_at);
  `);
  await db.execute({
    sql: 'DELETE FROM jwt_revocations WHERE expires_at <= ?;',
    args: [Math.floor(Date.now() / 1000)]
  });
}

module.exports = { ensureAuthSessionSchema };
