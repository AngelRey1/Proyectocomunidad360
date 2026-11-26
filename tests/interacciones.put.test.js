const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const { after, before, test } = require('node:test');
const express = require('express');

const routePath = path.resolve(__dirname, '../src/routes/interacciones.js');
const records = new Map();
const updates = [];
const emitted = [];

const colInteracciones = {
  async findOneAndUpdate(filter, update) {
    updates.push({ filter, update });
    const record = records.get(filter._id);
    if (!record) return null;
    Object.assign(record, update.$set);
    return { ...record };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === routePath) {
    if (request === '../db/astra') {
      return { colInteracciones, colCuarentena: {} };
    }
    if (request === '../db/turso') {
      return { execute: async () => ({ rows: [] }) };
    }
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
  app.use(express.json());
  app.set('io', {
    emit: (event, payload) => emitted.push({ event, payload })
  });
  app.use('/api/interacciones', router);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/interacciones`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

function resetFixture() {
  records.clear();
  updates.length = 0;
  emitted.length = 0;
  records.set('test-interaction', {
    _id: 'test-interaction',
    texto: 'Original',
    tema: 'musica',
    sentimiento: 0.1,
    etiquetas: ['arte']
  });
}

function jsonRequest(method, body) {
  return fetch(`${baseUrl}/test-interaction`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

test('PUT rejects incomplete editable representations without writing', async () => {
  resetFixture();

  const response = await jsonRequest('PUT', {
    texto: 'Reemplazo',
    tema: 'videojuegos',
    sentimiento: 0.8
  });

  assert.equal(response.status, 400);
  assert.equal(updates.length, 0);
  assert.equal((await response.json()).ok, false);
});

test('PUT replaces all editable fields and emits the change', async () => {
  resetFixture();

  const response = await jsonRequest('PUT', {
    texto: 'Texto reemplazado',
    tema: 'eventos_convenciones',
    sentimiento: -0.6,
    etiquetas: ['evento', 'aviso']
  });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(result.documento, {
    _id: 'test-interaction',
    texto: 'Texto reemplazado',
    tema: 'eventos_convenciones',
    sentimiento: -0.6,
    etiquetas: ['evento', 'aviso']
  });
  assert.equal(updates.length, 1);
  assert.equal(emitted[0].event, 'interaccion:modificada');
});

test('PATCH still allows a partial update', async () => {
  resetFixture();

  const response = await jsonRequest('PATCH', { sentimiento: -0.8 });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.documento.texto, 'Original');
  assert.equal(result.documento.sentimiento, -0.8);
  assert.deepEqual(result.documento.etiquetas, ['arte']);
});
