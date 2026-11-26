require('dotenv').config();
const { app } = require('../src/server');
const turso = require('../src/db/turso');
const { ensureAuthSessionSchema } = require('../src/db/auth-session');

async function probarAutenticacion() {
  console.log('=====================================================');
  console.log('🧪 PRUEBAS AUTOMATIZADAS DE SEGURIDAD (FASE 3)');
  console.log('=====================================================\n');

  const PORT = Number(process.env.C360_TEST_AUTH_PORT || 4001);
  const usuario = process.env.ADMIN_USERNAME;
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!usuario || !email || !password) {
    throw new Error('Configura ADMIN_USERNAME, ADMIN_EMAIL y ADMIN_PASSWORD para ejecutar esta prueba.');
  }

  await ensureAuthSessionSchema(turso);
  const server = app.listen(PORT);

  const BASE_URL = `http://localhost:${PORT}/api/auth`;

  try {
    // 1. Prueba: Intento con contraseña incorrecta
    console.log('1️⃣  Prueba: Login con credenciales inválidas...');
    const resBad = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identificador: usuario, password: 'contraseña-incorrecta-para-prueba' })
    });
    const dataBad = await resBad.json();
    console.log(`   Status: ${resBad.status} (Esperado: 401)`);
    console.log(`   Respuesta:`, dataBad);
    if (resBad.status !== 401) throw new Error('Fallo en prueba de credenciales inválidas');

    // 2. Prueba: Login con credenciales válidas
    console.log('\n2️⃣  Prueba: Login exitoso con credenciales correctas...');
    const resOk = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identificador: usuario, password })
    });
    const dataOk = await resOk.json();
    console.log(`   Status: ${resOk.status} (Esperado: 200)`);
    console.log(`   Token emitido (JWT): ${dataOk.token ? 'Sí (valor oculto)' : 'NO'}`);
    console.log(`   Usuario autenticado: ${dataOk.usuario?.usuario || 'NO'}`);
    if (resOk.status !== 200 || !dataOk.token) throw new Error('Fallo en login correcto');

    const token = dataOk.token;

    const resLoginCorreo = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identificador: email, password })
    });
    if (resLoginCorreo.status !== 200) throw new Error('Fallo al iniciar sesión usando el correo');
    console.log('   Login alternativo por correo: 200 (token no mostrado)');

    // 3. Prueba: Acceso a ruta protegida sin token
    console.log('\n3️⃣  Prueba: Acceso a endpoint protegido sin token...');
    const resSinToken = await fetch(`http://localhost:${PORT}/api/dashboard/protegido`);
    const dataSinToken = await resSinToken.json();
    console.log(`   Status: ${resSinToken.status} (Esperado: 401)`);
    console.log(`   Respuesta:`, dataSinToken);
    if (resSinToken.status !== 401) throw new Error('Fallo en bloqueo sin token');

    // 4. Prueba: Acceso a ruta protegida con token válido
    console.log('\n4️⃣  Prueba: Acceso a endpoint protegido con token JWT...');
    const resConToken = await fetch(`http://localhost:${PORT}/api/dashboard/protegido`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const dataConToken = await resConToken.json();
    console.log(`   Status: ${resConToken.status} (Esperado: 200)`);
    console.log(`   Respuesta:`, dataConToken);
    if (resConToken.status !== 200 || !dataConToken.ok) throw new Error('Fallo en acceso con token');

    // 5. Prueba: Validación de perfil
    console.log('\n5️⃣  Prueba: Validación de perfil (/api/auth/perfil)...');
    const resPerfil = await fetch(`${BASE_URL}/perfil`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const dataPerfil = await resPerfil.json();
    console.log(`   Status: ${resPerfil.status} (Esperado: 200)`);
    console.log(`   Respuesta:`, dataPerfil);
    if (resPerfil.status !== 200 || !dataPerfil.ok) throw new Error('Fallo al validar el perfil');

    console.log('\n6️⃣  Prueba: Cierre y revocación del token...');
    const resLogout = await fetch(`${BASE_URL}/logout`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const resTokenRevocado = await fetch(`${BASE_URL}/perfil`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    console.log(`   Logout: ${resLogout.status} (Esperado: 200)`);
    console.log(`   Perfil con token revocado: ${resTokenRevocado.status} (Esperado: 401)`);
    if (resLogout.status !== 200 || resTokenRevocado.status !== 401) {
      throw new Error('Fallo al revocar el token al cerrar sesión');
    }

    const resDashboardAnonimo = await fetch(`http://localhost:${PORT}/index.html`, { redirect: 'manual' });
    console.log(`   Dashboard sin cookie: ${resDashboardAnonimo.status} (Esperado: 302)`);
    if (resDashboardAnonimo.status !== 302) throw new Error('El HTML del dashboard no está protegido en servidor');

    console.log('\n7️⃣  Prueba: Sesión web en cookie HttpOnly...');
    const resLoginWeb = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-Client': 'dashboard'
      },
      body: JSON.stringify({ identificador: usuario, password })
    });
    const datosLoginWeb = await resLoginWeb.json();
    const cookieSet = resLoginWeb.headers.get('set-cookie');
    const cookieWeb = cookieSet?.split(';')[0];
    if (resLoginWeb.status !== 200 || datosLoginWeb.token || !cookieSet?.includes('HttpOnly') || !cookieWeb) {
      throw new Error('El login web no emitió una cookie HttpOnly sin exponer el token en el JSON');
    }

    const resDashboardWeb = await fetch(`http://localhost:${PORT}/index.html`, {
      headers: { Cookie: cookieWeb },
      redirect: 'manual'
    });
    if (resDashboardWeb.status !== 200) throw new Error('La cookie válida no habilitó el HTML del dashboard');

    const resLogoutWeb = await fetch(`${BASE_URL}/logout`, {
      method: 'POST',
      headers: { Cookie: cookieWeb }
    });
    const resDashboardTrasLogout = await fetch(`http://localhost:${PORT}/index.html`, {
      headers: { Cookie: cookieWeb },
      redirect: 'manual'
    });
    console.log(`   Cookie HttpOnly: emitida; dashboard: ${resDashboardWeb.status}; logout: ${resLogoutWeb.status}; acceso revocado: ${resDashboardTrasLogout.status}`);
    if (resLogoutWeb.status !== 200 || resDashboardTrasLogout.status !== 302) {
      throw new Error('La sesión web no se revocó correctamente al cerrar sesión');
    }

    console.log('\n=====================================================');
    console.log('🎉 TODAS LAS PRUEBAS DE LA FASE 3 PASARON CON ÉXITO');
    console.log('=====================================================');

  } finally {
    server.close();
  }
}

probarAutenticacion().catch(err => {
  console.error('\n❌ ERROR EN PRUEBAS:', err);
  process.exit(1);
});
