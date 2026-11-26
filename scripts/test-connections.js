require('dotenv').config();
const { createClient } = require('@libsql/client');
const { DataAPIClient } = require('@datastax/astra-db-ts');

async function testTurso() {
  console.log('🔄 Probando conexión a Turso Cloud...');
  if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
    throw new Error('Faltan variables TURSO_DATABASE_URL o TURSO_AUTH_TOKEN en .env');
  }

  const client = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });

  const res = await client.execute('SELECT 1 as connected;');
  console.log('✅ Turso Cloud conectado exitosamente:', res.rows);
  return client;
}

async function testAstra() {
  console.log('🔄 Probando conexión a DataStax Astra DB...');
  if (!process.env.ASTRA_DB_API_ENDPOINT || !process.env.ASTRA_DB_APPLICATION_TOKEN) {
    throw new Error('Faltan variables ASTRA_DB_API_ENDPOINT o ASTRA_DB_APPLICATION_TOKEN en .env');
  }

  const client = new DataAPIClient(process.env.ASTRA_DB_APPLICATION_TOKEN);
  const db = client.db(process.env.ASTRA_DB_API_ENDPOINT, {
    namespace: process.env.ASTRA_DB_KEYSPACE || 'default_keyspace'
  });

  const collections = await db.listCollections();
  console.log('✅ Astra DB conectado exitosamente.');
  console.log('   Keyspace actual:', process.env.ASTRA_DB_KEYSPACE || 'default_keyspace');
  console.log('   Colecciones existentes:', collections.map(c => c.name));
  return db;
}

async function main() {
  console.log('=============================================');
  console.log('🧪 VERIFICACIÓN DE CONEXIONES HÍBRIDAS');
  console.log('=============================================');

  let tursoOk = false;
  let astraOk = false;

  try {
    await testTurso();
    tursoOk = true;
  } catch (err) {
    console.error('❌ Error conectando a Turso:', err.message);
  }

  try {
    await testAstra();
    astraOk = true;
  } catch (err) {
    console.error('❌ Error conectando a Astra DB:', err.message);
  }

  console.log('=============================================');
  if (tursoOk && astraOk) {
    console.log('🎉 ¡AMBAS CONEXIONES FUNCIONAN A LA PERFECCIÓN!');
  } else {
    console.log('⚠️ Revisa los errores indicados arriba.');
  }
  console.log('=============================================');
}

main().catch(console.error);
