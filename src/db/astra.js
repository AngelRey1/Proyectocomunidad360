require('dotenv').config();
const { DataAPIClient } = require('@datastax/astra-db-ts');

if (!process.env.ASTRA_DB_API_ENDPOINT || !process.env.ASTRA_DB_APPLICATION_TOKEN) {
  throw new Error('Faltan variables ASTRA_DB_API_ENDPOINT o ASTRA_DB_APPLICATION_TOKEN en el archivo .env');
}

const client = new DataAPIClient(process.env.ASTRA_DB_APPLICATION_TOKEN, {
  httpOptions: { timeout: 60000 }
});

const astraDb = client.db(process.env.ASTRA_DB_API_ENDPOINT, {
  namespace: process.env.ASTRA_DB_KEYSPACE || 'default_keyspace'
});

const colInteracciones = astraDb.collection('interacciones_1000');
const colCuarentena = astraDb.collection('cuarentena');

module.exports = {
  astraDb,
  colInteracciones,
  colCuarentena
};
