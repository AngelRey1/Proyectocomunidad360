const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const { after, before, test } = require('node:test');
const express = require('express');

const routePath = path.resolve(__dirname, '../src/routes/metricas.js');
const activeUserIds = ['U_ACTIVE_POS', 'U_ACTIVE_NEU', 'U_ACTIVE_NEG'];
const milisegundosPorDia = 24 * 60 * 60 * 1000;
const timestampHoy = Date.now();
const timestampAyer = timestampHoy - milisegundosPorDia;
const interactions = [
  { _id: 'I1', id_usuario: 'U_ACTIVE_POS', sentimiento: 0.7, tipo: 'mensaje', tema: 'arte_comisiones', timestamp: new Date(timestampHoy).toISOString() },
  { _id: 'I2', id_usuario: 'U_ACTIVE_NEU', sentimiento: 0.05, tipo: 'mensaje', tema: 'arte_comisiones', timestamp: new Date(timestampAyer).toISOString() },
  { _id: 'I3', id_usuario: 'U_ACTIVE_NEG', sentimiento: -0.7, tipo: 'comentario', tema: 'reglas_moderacion', timestamp: 'invalid-date' },
  { _id: 'I4', id_usuario: 'U_INACTIVE_POS', sentimiento: 0.8, tipo: 'reaccion', tema: 'memes_humor', timestamp: new Date(timestampHoy - 31 * milisegundosPorDia).toISOString() },
  { _id: 'I5', id_usuario: 'U_UNKNOWN', sentimiento: 0, tipo: 'mensaje', tema: 'arte_comisiones' }
];

const turso = {
  async execute(query) {
    const sql = typeof query === 'string' ? query : query.sql;
    if (sql.includes("SELECT id_usuario FROM usuarios WHERE estatus = 'activo'")) {
      return { rows: activeUserIds.map(id_usuario => ({ id_usuario })) };
    }
    return {
      rows: [{
        total_usuarios: 4,
        activos: 3,
        en_riesgo: 1,
        inactivos: 0,
        sentimiento_promedio_usuarios: 0.2,
        mensajes_totales: 20,
        reacciones_totales: 10,
        consentimiento_si: 3,
        consentimiento_no: 1
      }]
    };
  }
};

const colInteracciones = {
  find() {
    return { toArray: async () => interactions };
  }
};

const colCuarentena = {
  find() {
    return { toArray: async () => [{ _id: 'Q1' }] };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === routePath) {
    if (request === '../db/turso') return turso;
    if (request === '../db/astra') return { colInteracciones, colCuarentena };
    if (request === '../middlewares/auth') {
      return { verificarToken: (req, res, next) => next() };
    }
    if (request === '../utils/geografia') {
      return { resolverCoordenadas: () => null };
    }
  }
  return originalLoad.call(this, request, parent, isMain);
};

let router;
try {
  router = require(routePath);
} finally {
  Module._load = originalLoad;
}

let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use('/api/metricas', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/metricas/dashboard`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

test('active-member sentiment chart excludes interactions from inactive and unknown users', async () => {
  const response = await fetch(baseUrl);
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(result.grafica_sentimiento_activos, {
    labels: ['Positivo (>0.1)', 'Neutro (-0.1 a 0.1)', 'Negativo (<-0.1)'],
    data: [1, 1, 1]
  });
  assert.deepEqual(result.grafica_sentimiento.data, [2, 2, 1]);
  assert.deepEqual(result.grafica_tipos_interaccion, {
    labels: ['mensaje', 'comentario', 'reaccion'],
    data: [3, 1, 1]
  });
  assert.deepEqual(result.grafica_temas, {
    labels: ['arte_comisiones', 'reglas_moderacion', 'memes_humor'],
    data: [3, 1, 1]
  });
});

test('activity chart includes 30 UTC days and only valid timestamps in the period', async () => {
  const response = await fetch(baseUrl);
  const result = await response.json();
  const { labels, data } = result.grafica_actividad_30d;
  const fechaHoy = new Date(timestampHoy).toISOString().slice(0, 10);
  const fechaAyer = new Date(timestampAyer).toISOString().slice(0, 10);
  const fechaActual = new Date().toISOString().slice(0, 10);
  const fechaAnterior = new Date(Date.now() - milisegundosPorDia).toISOString().slice(0, 10);

  assert.equal(response.status, 200);
  assert.equal(labels.length, 30);
  assert.ok([fechaActual, fechaAnterior].includes(labels.at(-1)));
  assert.equal(data[labels.indexOf(fechaHoy)], 1);
  assert.equal(data[labels.indexOf(fechaAyer)], 1);
  assert.equal(data.reduce((total, valor) => total + valor, 0), 2);
});
