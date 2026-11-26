require('dotenv').config();
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const { app } = require('../src/server');
const turso = require('../src/db/turso');
const { ensureAuthSessionSchema } = require('../src/db/auth-session');

async function testApi() {
  console.log('=====================================================');
  console.log('🧪 PRUEBAS AUTOMATIZADAS DE API REST (FASE 4)');
  console.log('=====================================================\n');

  const PORT = Number(process.env.C360_TEST_API_PORT || 4002);
  if (!process.env.JWT_SECRET) throw new Error('Configura JWT_SECRET para ejecutar esta prueba.');
  await ensureAuthSessionSchema(turso);
  const server = app.listen(PORT);
  const BASE = `http://localhost:${PORT}/api`;

  // Generar token JWT válido para las pruebas
  const token = jwt.sign(
    { id: 1, usuario: 'test-admin', email: 'admin@community360.com', nombre: 'Test Admin', rol: 'superadmin' },
    process.env.JWT_SECRET,
    { expiresIn: '1h', jwtid: randomUUID() }
  );
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  try {
    // 1. GET /api/usuarios/kpis
    console.log('1️⃣  GET /api/usuarios/kpis (Turso SQL)...');
    const resKpis = await fetch(`${BASE}/usuarios/kpis`, { headers });
    const dataKpis = await resKpis.json();
    console.log(`   Status: ${resKpis.status}`);
    console.log('   KPIs obtenidos:', dataKpis.datos);
    if (resKpis.status !== 200) throw new Error('Error en KPIs');

    // 2. GET /api/usuarios (paginación)
    console.log('\n2️⃣  GET /api/usuarios?limit=5 (Turso SQL)...');
    const resUsers = await fetch(`${BASE}/usuarios?limit=5`, { headers });
    const dataUsers = await resUsers.json();
    console.log(`   Status: ${resUsers.status}, Total usuarios: ${dataUsers.paginacion.total}`);
    console.log(`   Retornados: ${dataUsers.usuarios.length} filas`);
    if (resUsers.status !== 200 || dataUsers.usuarios.length !== 5) throw new Error('Error en usuarios');

    // 3. GET /api/usuarios/:id (Existente)
    console.log('\n3️⃣  GET /api/usuarios/U000001 (Turso SQL)...');
    const resUser1 = await fetch(`${BASE}/usuarios/U000001`, { headers });
    const dataUser1 = await resUser1.json();
    console.log(`   Status: ${resUser1.status}, Alias: ${dataUser1.usuario?.alias}`);
    if (resUser1.status !== 200) throw new Error('Error en usuario por ID');

    // 4. GET /api/usuarios/:id (Inexistente -> 404)
    console.log('\n4️⃣  GET /api/usuarios/U_INEXISTENTE (404 Not Found)...');
    const res404 = await fetch(`${BASE}/usuarios/U_INEXISTENTE`, { headers });
    console.log(`   Status: ${res404.status} (Esperado: 404)`);
    if (res404.status !== 404) throw new Error('Error esperando 404');

    // 5. GET /api/interacciones (Astra DB)
    console.log('\n5️⃣  GET /api/interacciones?limit=5 (Astra DB NoSQL)...');
    const resInter = await fetch(`${BASE}/interacciones?limit=5`, { headers });
    const dataInter = await resInter.json();
    console.log(`   Status: ${resInter.status}, Documentos: ${dataInter.interacciones?.length}`);
    if (resInter.status !== 200) throw new Error('Error en interacciones');

    // 6. POST /api/interacciones (Validación: falta de campos -> 400 Bad Request)
    console.log('\n6️⃣  POST /api/interacciones (Incompleto -> 400 Bad Request)...');
    const resBadPost = await fetch(`${BASE}/interacciones`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ canal: 'Facebook' })
    });
    console.log(`   Status: ${resBadPost.status} (Esperado: 400)`);
    if (resBadPost.status !== 400) throw new Error('Error esperando 400');

    // 7. POST /api/interacciones (sentimiento fuera del rango -> 400)
    console.log('\n7️⃣  POST /api/interacciones con sentimiento fuera de rango (400 Bad Request)...');
    const resSentimientoInvalido = await fetch(`${BASE}/interacciones`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id_usuario: 'U999999_TEST',
        canal: 'Discord',
        tipo: 'mensaje',
        sentimiento: 2
      })
    });
    if (resSentimientoInvalido.status !== 400) throw new Error('El sentimiento fuera de rango debe rechazarse con 400');

    // 8. PATCH /api/interacciones (sentimiento no numérico -> 400)
    const resPatchInvalido = await fetch(`${BASE}/interacciones/I_VALIDACION_TEST`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ sentimiento: '0.5abc' })
    });
    if (resPatchInvalido.status !== 400) throw new Error('El sentimiento no numérico debe rechazarse con 400');

    // 9. POST /api/interacciones (Usuario huérfano -> 202 Cuarentena)
    console.log('\n9️⃣  POST /api/interacciones con usuario inexistente (Aislamiento a Cuarentena)...');
    const resHuerfano = await fetch(`${BASE}/interacciones`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id_usuario: 'U999999_TEST',
        canal: 'Discord',
        tipo: 'mensaje',
        texto: 'Mensaje de prueba con usuario no registrado',
        etiquetas: 'test|cuarentena'
      })
    });
    const dataHuerfano = await resHuerfano.json();
    console.log(`   Status: ${resHuerfano.status} (Esperado: 202)`);
    console.log(`   Cuarentena?: ${dataHuerfano.cuarentena}, Motivo: ${dataHuerfano.documento?.auditoria_cuarentena?.motivo_rechazo}`);
    if (resHuerfano.status !== 202 || !dataHuerfano.cuarentena) throw new Error('Error en cuarentena');

    // 10. POST /api/interacciones (Usuario válido -> 201 Created)
    console.log('\n🔟 POST /api/interacciones con usuario válido U000852 (201 Created)...');
    const resValido = await fetch(`${BASE}/interacciones`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id_usuario: 'U000852',
        canal: 'Facebook',
        tipo: 'comentario',
        texto: 'Nueva interacción creada desde la API REST',
        pais: 'México',
        estado: 'Yucatán',
        ciudad: 'Mérida',
        etiquetas: ['musica', 'evento']
      })
    });
    const dataValido = await resValido.json();
    console.log(`   Status: ${resValido.status} (Esperado: 201)`);
    console.log(`   ID generado: ${dataValido.documento?._id}, Ubicacion adjuntada?: ${!!dataValido.documento?.ubicacion}`);
    if (resValido.status !== 201) throw new Error('Error creando interacción válida');

    // 11. GET /api/cuarentena
    console.log('\n1️⃣1️⃣ GET /api/cuarentena?limit=3 (Astra DB NoSQL)...');
    const resCuar = await fetch(`${BASE}/cuarentena?limit=3`, { headers });
    const dataCuar = await resCuar.json();
    console.log(`   Status: ${resCuar.status}, Registros retornados: ${dataCuar.cuarentena?.length}`);
    if (resCuar.status !== 200) throw new Error('Error en cuarentena');

    console.log('\n=====================================================');
    console.log('🎉 TODAS LAS PRUEBAS DE LA API REST (FASE 4) PASARON CON ÉXITO');
    console.log('=====================================================');

  } finally {
    server.close();
  }
}

testApi().catch(err => {
  console.error('\n❌ ERROR EN PRUEBAS API:', err);
  process.exit(1);
});
