require('dotenv').config();
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const { createClient } = require('@libsql/client');
const { DataAPIClient } = require('@datastax/astra-db-ts');
const { ensureAdminSchema } = require('../src/db/admin-schema');

// Función auxiliar para leer CSVs eliminando BOM
function leerCsv(rutaArchivo) {
  return new Promise((resolve, reject) => {
    const filas = [];
    fs.createReadStream(rutaArchivo, { encoding: 'utf8' })
      .pipe(csv({ mapHeaders: ({ header }) => header.replace(/^\ufeff/, '').trim() }))
      .on('data', data => filas.push(data))
      .on('end', () => resolve(filas))
      .on('error', reject);
  });
}

// Función para convertir fecha DD/MM/YYYY a ISO YYYY-MM-DD
function normalizarFecha(fechaStr) {
  if (!fechaStr || typeof fechaStr !== 'string') return null;
  const partes = fechaStr.trim().split('/');
  if (partes.length === 3) {
    const dia = partes[0].padStart(2, '0');
    const mes = partes[1].padStart(2, '0');
    const anio = partes[2];
    return `${anio}-${mes}-${dia}`;
  }
  return fechaStr.trim();
}

async function ejecutarETL() {
  console.log('=====================================================');
  console.log('🚀 INICIANDO PIPELINE ETL - COMMUNITY 360 (FASE 2)');
  console.log('=====================================================\n');

  // Lectura de archivos originales
  console.log('📂 Leyendo archivos CSV originales...');
  const usuariosRaw = await leerCsv('data/comunidad_virtual_usuarios.csv');
  const interaccionesRaw = await leerCsv('data/comunidad_virtual_1000_interacciones.csv');
  console.log(`   - Usuarios crudos leídos: ${usuariosRaw.length}`);
  console.log(`   - Interacciones crudas leídas: ${interaccionesRaw.length}\n`);

  // ----------------------------------------------------------------
  // ETAPA 1: Eliminación de Duplicados
  // ----------------------------------------------------------------
  console.log('⚙️  [Etapa 1] Eliminación de registros duplicados...');
  const usuariosUnicos = [];
  const setUserId = new Set();
  const setAlias = new Set();
  let dupUsers = 0;

  for (const u of usuariosRaw) {
    const id = u.id_usuario ? u.id_usuario.trim() : '';
    const alias = u.alias ? u.alias.trim() : '';
    if (!id || setUserId.has(id) || setAlias.has(alias)) {
      dupUsers++;
      continue;
    }
    setUserId.add(id);
    setAlias.add(alias);
    usuariosUnicos.push(u);
  }

  const interaccionesUnicas = [];
  const setInterId = new Set();
  let dupInter = 0;

  for (const i of interaccionesRaw) {
    const id = i.id_interaccion ? i.id_interaccion.trim() : '';
    if (!id || setInterId.has(id)) {
      dupInter++;
      continue;
    }
    setInterId.add(id);
    interaccionesUnicas.push(i);
  }
  console.log(`   - Duplicados eliminados en usuarios: ${dupUsers}`);
  console.log(`   - Duplicados eliminados en interacciones: ${dupInter}\n`);

  // ----------------------------------------------------------------
  // ETAPA 2, 3 y 4: Normalización, Estandarización y Validación de Tipos
  // ----------------------------------------------------------------
  console.log('⚙️  [Etapas 2, 3 y 4] Normalización, Estandarización y Tipado...');
  
  // Mapeo y depuración de Usuarios
  // (Nota de retroalimentación: se retiran columnas geográficas en SQL para cumplir 3FN)
  const usuariosDepurados = usuariosUnicos.map(u => ({
    id_usuario: u.id_usuario.trim(),
    alias: u.alias.trim(),
    fecha_ingreso: normalizarFecha(u.fecha_ingreso),
    zona_horaria: (u.zona_horaria || '').trim(),
    rango_edad: (u.rango_edad || '').trim(),
    especie_fursona: u.especie_fursona ? u.especie_fursona.trim() : null,
    interes_principal: u.interes_principal ? u.interes_principal.trim() : null,
    plataforma_principal: (u.plataforma_principal || '').trim(),
    es_artista: parseInt(u.es_artista, 10) === 1 ? 1 : 0,
    mensajes_30d: parseInt(u.mensajes_30d, 10) || 0,
    reacciones_30d: parseInt(u.reacciones_30d, 10) || 0,
    eventos_asistidos: parseInt(u.eventos_asistidos, 10) || 0,
    comisiones_compradas: parseInt(u.comisiones_compradas, 10) || 0,
    sentimiento_promedio: u.sentimiento_promedio ? parseFloat(u.sentimiento_promedio) : null,
    ultima_actividad: normalizarFecha(u.ultima_actividad),
    estatus: (u.estatus || 'activo').trim(),
    consentimiento_datos: (u.consentimiento_datos || 'no').trim().toLowerCase()
  }));

  // Crear mapa rápido para validar usuarios y consultar consentimiento
  const mapaUsuarios = new Map();
  usuariosDepurados.forEach(u => mapaUsuarios.set(u.id_usuario, u));

  // ----------------------------------------------------------------
  // ETAPA 5 y 6: Integridad Referencial y Privacidad
  // ----------------------------------------------------------------
  console.log('⚙️  [Etapas 5 y 6] Verificación de Referencias y Privacidad...');
  const interaccionesValidas = [];
  const cuarentenaRechazados = [];
  const fechaProceso = new Date().toISOString();

  let normalizadosSinTexto = 0;
  let geodatosOmitidos = 0;

  for (const i of interaccionesUnicas) {
    const idUsuario = i.id_usuario ? i.id_usuario.trim() : '';
    const tipo = (i.tipo || '').trim();
    
    // Normalizar texto vacío
    let texto = i.texto && i.texto.trim() !== '' ? i.texto.trim() : null;
    if (tipo === 'reaccion') {
      texto = null;
      normalizadosSinTexto++;
    }

    // Separación de etiquetas multivaluadas
    let etiquetasArray = [];
    if (i.etiquetas && i.etiquetas.trim() !== '') {
      etiquetasArray = i.etiquetas.split('|').map(t => t.trim()).filter(Boolean);
    }

    const payloadBase = {
      _id: i.id_interaccion.trim(),
      id_usuario: idUsuario,
      timestamp: i.timestamp ? i.timestamp.trim() : fechaProceso,
      canal: (i.canal || '').trim(),
      tipo: tipo,
      texto: texto,
      tema: (i.tema || '').trim(),
      sentimiento: i.sentimiento ? parseFloat(i.sentimiento) : 0,
      idioma: (i.idioma || 'es').trim(),
      dispositivo: (i.dispositivo || '').trim(),
      metricas: {
        longitud_texto: parseInt(i.longitud_texto, 10) || 0,
        reacciones_recibidas: parseInt(i.reacciones_recibidas, 10) || 0
      },
      etiquetas: etiquetasArray
    };

    // Verificación de Integridad: ¿Existe en el padrón de usuarios?
    if (mapaUsuarios.has(idUsuario)) {
      const usuarioInfo = mapaUsuarios.get(idUsuario);

      // Regla de Privacidad por Diseño (Consentimiento)
      if (usuarioInfo.consentimiento_datos === 'si' && i.pais && i.pais.trim() !== '') {
        payloadBase.ubicacion = {
          pais: i.pais.trim(),
          estado: (i.estado || '').trim(),
          ciudad: (i.ciudad || '').trim()
        };
      } else {
        // Se descarta el subdocumento ubicación por completo
        geodatosOmitidos++;
      }

      interaccionesValidas.push(payloadBase);
    } else {
      // Registro Huérfano -> Envío a Cuarentena
      cuarentenaRechazados.push({
        _id: payloadBase._id,
        id_usuario_origen: idUsuario,
        timestamp_evento: payloadBase.timestamp,
        canal: payloadBase.canal,
        tipo: payloadBase.tipo,
        texto: payloadBase.texto,
        tema: payloadBase.tema,
        sentimiento: payloadBase.sentimiento,
        idioma: payloadBase.idioma,
        dispositivo: payloadBase.dispositivo,
        etiquetas: payloadBase.etiquetas,
        auditoria_cuarentena: {
          motivo_rechazo: 'ID_USUARIO_INEXISTENTE',
          descripcion: `El id_usuario '${idUsuario}' no existe en el padron maestro de Turso SQL`,
          fecha_procesamiento: fechaProceso
        }
      });
    }
  }

  console.log(`   - Interacciones válidas clasificadas: ${interaccionesValidas.length}`);
  console.log(`   - Interacciones huérfanas enviadas a Cuarentena: ${cuarentenaRechazados.length}`);
  console.log(`   - Reacciones con texto normalizado a null: ${normalizadosSinTexto}`);
  console.log(`   - Interacciones con geodatos omitidos por privacidad: ${geodatosOmitidos}\n`);

  // ----------------------------------------------------------------
  // ETAPA 7: Generación de Archivos Depurados Locales
  // ----------------------------------------------------------------
  console.log('⚙️  [Etapa 7] Exportando datasets depurados para auditoría...');
  const dirDepurados = path.join(__dirname, '..', 'data', 'depurados');
  if (!fs.existsSync(dirDepurados)) {
    fs.mkdirSync(dirDepurados, { recursive: true });
  }

  fs.writeFileSync(path.join(dirDepurados, 'usuarios_depurados.json'), JSON.stringify(usuariosDepurados, null, 2));
  fs.writeFileSync(path.join(dirDepurados, 'interacciones_validas.json'), JSON.stringify(interaccionesValidas, null, 2));
  fs.writeFileSync(path.join(dirDepurados, 'cuarentena_rechazados.json'), JSON.stringify(cuarentenaRechazados, null, 2));

  // Generar también un CSV limpio de usuarios para respaldo
  const headersUsuarios = Object.keys(usuariosDepurados[0]).join(',');
  const filasUsuariosCsv = usuariosDepurados.map(u => Object.values(u).map(v => v === null ? '' : `"${v}"`).join(','));
  fs.writeFileSync(path.join(dirDepurados, 'usuarios_depurados.csv'), [headersUsuarios, ...filasUsuariosCsv].join('\n'));

  console.log(`   ✅ Archivos exportados en ${dirDepurados}:`);
  console.log('      - usuarios_depurados.json / usuarios_depurados.csv');
  console.log('      - interacciones_validas.json');
  console.log('      - cuarentena_rechazados.json\n');

  // ----------------------------------------------------------------
  // ETAPA 8: Carga en la Nube (Turso SQL + DataStax Astra DB)
  // ----------------------------------------------------------------
  console.log('⚙️  [Etapa 8] Carga en la nube (Arquitectura Híbrida)...');

  // 8.1 Carga a Turso Cloud (SQL)
  console.log('   🏛️  Conectando a Turso Cloud (LibSQL)...');
  const turso = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
  });

  // Crear tabla usuarios normalizada (sin columnas de ubicación)
  await turso.execute(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id_usuario TEXT PRIMARY KEY,
      alias TEXT NOT NULL,
      fecha_ingreso TEXT NOT NULL,
      zona_horaria TEXT NOT NULL,
      rango_edad TEXT NOT NULL,
      especie_fursona TEXT,
      interes_principal TEXT,
      plataforma_principal TEXT NOT NULL,
      es_artista INTEGER NOT NULL,
      mensajes_30d INTEGER DEFAULT 0,
      reacciones_30d INTEGER DEFAULT 0,
      eventos_asistidos INTEGER DEFAULT 0,
      comisiones_compradas INTEGER DEFAULT 0,
      sentimiento_promedio REAL,
      ultima_actividad TEXT,
      estatus TEXT NOT NULL,
      consentimiento_datos TEXT NOT NULL
    );
  `);

  await ensureAdminSchema(turso);

  console.log('   🏛️  Insertando registros en Turso...');
  // Limpiar usuarios previos para carga limpia
  await turso.execute('DELETE FROM usuarios;');

  // Inserción en bloques de 50 para alto rendimiento
  const batchSize = 50;
  for (let i = 0; i < usuariosDepurados.length; i += batchSize) {
    const chunk = usuariosDepurados.slice(i, i + batchSize);
    const stmts = chunk.map(u => ({
      sql: `INSERT OR REPLACE INTO usuarios (
        id_usuario, alias, fecha_ingreso, zona_horaria, rango_edad,
        especie_fursona, interes_principal, plataforma_principal,
        es_artista, mensajes_30d, reacciones_30d, eventos_asistidos,
        comisiones_compradas, sentimiento_promedio, ultima_actividad,
        estatus, consentimiento_datos
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        u.id_usuario, u.alias, u.fecha_ingreso, u.zona_horaria, u.rango_edad,
        u.especie_fursona, u.interes_principal, u.plataforma_principal,
        u.es_artista, u.mensajes_30d, u.reacciones_30d, u.eventos_asistidos,
        u.comisiones_compradas, u.sentimiento_promedio, u.ultima_actividad,
        u.estatus, u.consentimiento_datos
      ]
    }));
    await turso.batch(stmts, 'write');
  }
  const countTurso = await turso.execute('SELECT COUNT(*) as total FROM usuarios;');
  console.log(`   ✅ Turso Cloud cargado exitosamente. Total filas en tabla usuarios: ${countTurso.rows[0].total}`);

  // 8.2 Carga a DataStax Astra DB (NoSQL)
  console.log('\n   ⚡ Conectando a DataStax Astra DB (NoSQL)...');
  const astraClient = new DataAPIClient(process.env.ASTRA_DB_APPLICATION_TOKEN, {
    httpOptions: { timeout: 60000 }
  });
  const astraDb = astraClient.db(process.env.ASTRA_DB_API_ENDPOINT, {
    namespace: process.env.ASTRA_DB_KEYSPACE || 'default_keyspace'
  });

  // Asegurar colecciones
  const colecciones = await astraDb.listCollections();
  const nombresCol = colecciones.map(c => c.name);

  if (!nombresCol.includes('interacciones_1000')) {
    console.log("   ⚡ Creando colección 'interacciones_1000'...");
    await astraDb.createCollection('interacciones_1000');
  }
  if (!nombresCol.includes('cuarentena')) {
    console.log("   ⚡ Creando colección 'cuarentena'...");
    await astraDb.createCollection('cuarentena');
  }

  const colInteracciones = astraDb.collection('interacciones_1000');
  const colCuarentena = astraDb.collection('cuarentena');

  // Limpiar colecciones previas para garantizar reproducibilidad
  await colInteracciones.deleteMany({});
  await colCuarentena.deleteMany({});

  console.log('   ⚡ Insertando documentos válidos en interacciones_1000...');
  if (interaccionesValidas.length > 0) {
    // Inserción en bloques de 50
    for (let i = 0; i < interaccionesValidas.length; i += 50) {
      const lote = interaccionesValidas.slice(i, i + 50);
      await colInteracciones.insertMany(lote);
    }
  }

  console.log('   ⚡ Insertando documentos en cuarentena...');
  if (cuarentenaRechazados.length > 0) {
    for (let i = 0; i < cuarentenaRechazados.length; i += 50) {
      const lote = cuarentenaRechazados.slice(i, i + 50);
      await colCuarentena.insertMany(lote);
    }
  }

  const countInter = await colInteracciones.countDocuments({}, 1000);
  const countCuar = await colCuarentena.countDocuments({}, 1000);
  console.log(`   ✅ Astra DB cargado exitosamente:`);
  console.log(`      - Colección 'interacciones_1000': ${countInter} documentos`);
  console.log(`      - Colección 'cuarentena': ${countCuar} documentos`);

  console.log('\n=====================================================');
  console.log('🎉 PIPELINE ETL FINALIZADO CON ÉXITO');
  console.log('=====================================================');
}

ejecutarETL().catch(err => {
  console.error('\n❌ ERROR FATAL EN EL ETL:', err);
  process.exit(1);
});
