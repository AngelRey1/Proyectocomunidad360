require('dotenv').config();

async function simularPostman() {
  console.log('=====================================================');
  console.log('🚀 SIMULADOR DE OPERACIONES POSTMAN (FASE 5)');
  console.log('=====================================================\n');

  const BASE_URL = 'http://localhost:4000/api';
  const identificador = process.env.ADMIN_USERNAME || process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!identificador || !password) {
    throw new Error('Configura ADMIN_USERNAME o ADMIN_EMAIL, junto con ADMIN_PASSWORD, para iniciar sesión.');
  }

  // 1. Obtener Token de Administrador
  console.log('🔑 Obteniendo Token JWT desde /api/auth/login...');
  const resLogin = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identificador,
      password
    })
  });

  const dataLogin = await resLogin.json();
  if (!resLogin.ok) {
    throw new Error('No se pudo iniciar sesión. Asegúrate de que el servidor esté corriendo (node src/server.js).');
  }

  const token = dataLogin.token;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  console.log('✅ Token obtenido con éxito.\n');

  // 2. Simulación de POST: Interacción Válida (Usuario U000852)
  console.log('📡 [POSTMAN SIMULATION 1] Enviando POST /api/interacciones (Interacción Válida)...');
  const nuevaInteraccion = {
    id_usuario: 'U000852',
    canal: 'Telegram',
    tipo: 'mensaje',
    texto: '¡Hola a todos! Este mensaje se envió desde Postman y apareció en el Dashboard sin recargar.',
    tema: 'general',
    sentimiento: 0.85,
    etiquetas: 'demo|postman|websockets',
    pais: 'México',
    ciudad: 'Mérida'
  };

  const resPost = await fetch(`${BASE_URL}/interacciones`, {
    method: 'POST',
    headers,
    body: JSON.stringify(nuevaInteraccion)
  });
  const dataPost = await resPost.json();
  console.log(`   Status: ${resPost.status}`);
  console.log(`   ID Creado: ${dataPost.documento?._id}`);
  console.log('   👉 Revisa el Dashboard: la tarjeta debe aparecer arriba con resplandor morado.\n');

  const idCreado = dataPost.documento?._id;

  // Esperar 4 segundos para apreciar el cambio en pantalla
  await new Promise(r => setTimeout(r, 4000));

  // 3. Simulación de POST: Interacción Huérfana (Usuario Inexistente)
  console.log('⚠️ [POSTMAN SIMULATION 2] Enviando POST /api/interacciones con Usuario Inexistente...');
  const resHuerfano = await fetch(`${BASE_URL}/interacciones`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id_usuario: 'U999999_DESCONOCIDO',
      canal: 'Discord',
      tipo: 'mensaje',
      texto: 'Este usuario no está registrado en Turso SQL y debe ir a Cuarentena.',
      etiquetas: 'rechazo|auditoria'
    })
  });
  const dataHuerfano = await resHuerfano.json();
  console.log(`   Status: ${resHuerfano.status} (202 Accepted)`);
  console.log(`   Motivo: ${dataHuerfano.documento?.auditoria_cuarentena?.motivo_rechazo}`);
  console.log('   👉 Revisa el Dashboard: la alerta roja debe aparecer en el panel derecho de Cuarentena.\n');

  await new Promise(r => setTimeout(r, 4000));

  // 4. Simulación de PATCH: Modificar la interacción creada
  if (idCreado) {
    console.log(`✏️ [POSTMAN SIMULATION 3] Enviando PATCH /api/interacciones/${idCreado} (Modificar texto)...`);
    const resPatch = await fetch(`${BASE_URL}/interacciones/${idCreado}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        texto: '¡TEXTO ACTUALIZADO DESDE POSTMAN! El cambio se reflejó en vivo con pulso amarillo.',
        sentimiento: 0.99
      })
    });
    const dataPatch = await resPatch.json();
    console.log(`   Status: ${resPatch.status}`);
    console.log('   👉 Revisa el Dashboard: la tarjeta debe actualizar su contenido en vivo.\n');

    await new Promise(r => setTimeout(r, 4000));

    // 5. Simulación de DELETE: Eliminar la interacción creada
    console.log(`🗑️ [POSTMAN SIMULATION 4] Enviando DELETE /api/interacciones/${idCreado}...`);
    const resDel = await fetch(`${BASE_URL}/interacciones/${idCreado}`, {
      method: 'DELETE',
      headers
    });
    console.log(`   Status: ${resDel.status}`);
    console.log('   👉 Revisa el Dashboard: la tarjeta debe desvanecerse y eliminarse del DOM.\n');
  }

  console.log('=====================================================');
  console.log('🎉 DEMOSTRACIÓN DE WEBSOCKETS COMPLETADA CON ÉXITO');
  console.log('=====================================================');
}

simularPostman().catch(console.error);
