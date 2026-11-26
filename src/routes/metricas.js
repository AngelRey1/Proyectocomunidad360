const express = require('express');
const router = express.Router();
const turso = require('../db/turso');
const { colInteracciones, colCuarentena } = require('../db/astra');
const { verificarToken } = require('../middlewares/auth');
const { resolverCoordenadas } = require('../utils/geografia');

router.use(verificarToken);

router.get('/map-config', (req, res) => {
  const apiKey = process.env.CARTO_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      mensaje: 'La clave de CARTO no está configurada.'
    });
  }

  res.set('Cache-Control', 'private, no-store');
  return res.status(200).json({ ok: true, apiKey });
});

// GET /api/metricas/dashboard - Datos analíticos históricos para gráficos y mapa
router.get('/dashboard', async (req, res) => {
  try {
    // 1. Métricas de Turso SQL (Padrón de Usuarios)
    const sqlUsers = `
      SELECT 
        COUNT(*) as total_usuarios,
        SUM(CASE WHEN estatus = 'activo' THEN 1 ELSE 0 END) as activos,
        SUM(CASE WHEN estatus = 'en_riesgo' THEN 1 ELSE 0 END) as en_riesgo,
        SUM(CASE WHEN estatus = 'inactivo' THEN 1 ELSE 0 END) as inactivos,
        ROUND(AVG(sentimiento_promedio), 3) as sentimiento_promedio_usuarios,
        SUM(mensajes_30d) as mensajes_totales,
        SUM(reacciones_30d) as reacciones_totales,
        SUM(CASE WHEN consentimiento_datos = 'si' THEN 1 ELSE 0 END) as consentimiento_si,
        SUM(CASE WHEN consentimiento_datos = 'no' THEN 1 ELSE 0 END) as consentimiento_no
      FROM usuarios;
    `;
    const [resTurso, resUsuariosActivos] = await Promise.all([
      turso.execute(sqlUsers),
      turso.execute("SELECT id_usuario FROM usuarios WHERE estatus = 'activo';")
    ]);
    const uStats = resTurso.rows[0];
    const usuariosActivos = new Set(resUsuariosActivos.rows.map(usuario => usuario.id_usuario));

    // 2. Métricas de Astra DB (Interacciones y Cuarentena)
    const [docs, documentosCuarentena] = await Promise.all([
      colInteracciones.find({}).toArray(),
      colCuarentena.find({}, { projection: { _id: 1 } }).toArray()
    ]);
    const totalCuarentena = documentosCuarentena.length;

    // Agregación de canales
    const canalesCount = {
      Telegram: 0,
      Facebook: 0,
      Instagram: 0,
      TikTok: 0,
      'Twitter/X': 0,
      Discord: 0
    };
    const tiposInteraccionCount = new Map();
    const temasInteraccionCount = new Map();

    // Agregación de sentimiento
    let positivos = 0;
    let neutros = 0;
    let negativos = 0;
    let sumaSentimiento = 0;
    let positivosActivos = 0;
    let neutrosActivos = 0;
    let negativosActivos = 0;

    // Agregación de ciudades (Mapa de calor) - Solo interacciones con ubicación explícita (consentimiento 'si')
    const ciudadesMap = new Map();

    docs.forEach(doc => {
      // Canales
      const canal = doc.canal || 'Otro';
      if (canalesCount[canal] !== undefined) canalesCount[canal]++;
      else canalesCount[canal] = 1;

      const tipo = typeof doc.tipo === 'string' && doc.tipo.trim() ? doc.tipo.trim() : 'Otro';
      tiposInteraccionCount.set(tipo, (tiposInteraccionCount.get(tipo) || 0) + 1);
      const tema = typeof doc.tema === 'string' && doc.tema.trim() ? doc.tema.trim() : 'Sin tema';
      temasInteraccionCount.set(tema, (temasInteraccionCount.get(tema) || 0) + 1);

      // Sentimiento
      const s = parseFloat(doc.sentimiento) || 0;
      sumaSentimiento += s;
      if (s > 0.1) positivos++;
      else if (s < -0.1) negativos++;
      else neutros++;

      if (usuariosActivos.has(doc.id_usuario)) {
        if (s > 0.1) positivosActivos++;
        else if (s < -0.1) negativosActivos++;
        else neutrosActivos++;
      }

      // Mapa Geográfico: Respetar consentimiento de privacidad
      if (doc.ubicacion && doc.ubicacion.ciudad) {
        const ubicacion = resolverCoordenadas(doc.ubicacion.ciudad, doc.ubicacion.pais);
        if (ubicacion) {
          const clave = `${ubicacion.pais}|${ubicacion.ciudad}`;
          const punto = ciudadesMap.get(clave) || { ...ubicacion, intensidad: 0 };
          punto.intensidad++;
          ciudadesMap.set(clave, punto);
        }
      }
    });

    const puntosMapa = Array.from(ciudadesMap.values());

    const totalInteracciones = docs.length;
    const tiposInteraccion = Array.from(tiposInteraccionCount.entries())
      .sort((a, b) => b[1] - a[1]);
    const temasInteraccion = Array.from(temasInteraccionCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const sentimientoPromedioInteracciones = totalInteracciones > 0 ? (sumaSentimiento / totalInteracciones) : 0;
    const ahora = Date.now();
    const inicioVentanaActividad = ahora - (30 * 24 * 60 * 60 * 1000);
    const actividadApi30d = docs.reduce((total, doc) => {
      if (doc.fuente_registro !== 'api') return total;
      const timestamp = Date.parse(doc.timestamp);
      return Number.isFinite(timestamp) && timestamp >= inicioVentanaActividad && timestamp <= ahora
        ? total + 1
        : total;
    }, 0);
    const milisegundosPorDia = 24 * 60 * 60 * 1000;
    const fechaHoyUtc = new Date(ahora);
    const inicioHoyUtc = Date.UTC(
      fechaHoyUtc.getUTCFullYear(),
      fechaHoyUtc.getUTCMonth(),
      fechaHoyUtc.getUTCDate()
    );
    const inicioActividad30d = inicioHoyUtc - (29 * milisegundosPorDia);
    const actividadPorDia = new Map(
      Array.from({ length: 30 }, (_, indice) => {
        const fecha = new Date(inicioActividad30d + (indice * milisegundosPorDia))
          .toISOString()
          .slice(0, 10);
        return [fecha, 0];
      })
    );
    docs.forEach(doc => {
      if (typeof doc.timestamp !== 'string') return;
      const timestamp = Date.parse(doc.timestamp);
      if (!Number.isFinite(timestamp) || timestamp < inicioActividad30d || timestamp > ahora) return;

      const fecha = new Date(timestamp).toISOString().slice(0, 10);
      actividadPorDia.set(fecha, actividadPorDia.get(fecha) + 1);
    });

    // 3. Definiciones Matemáticas Formales de Indicadores Dinámicos:
    // a) Tasa de Compromiso (Engagement Rate): Total actividad / Total usuarios
    const actividadHistorica = (Number(uStats.mensajes_totales) || 0) + (Number(uStats.reacciones_totales) || 0);
    const engagementRate = uStats.total_usuarios > 0
      ? Number(((actividadHistorica + actividadApi30d) / uStats.total_usuarios).toFixed(2))
      : 0;

    // b) Tasa de Retención Saludable: (Activos / Total) * 100
    const tasaRetencion = uStats.total_usuarios > 0 
      ? Number(((uStats.activos / uStats.total_usuarios) * 100).toFixed(1)) 
      : 0;

    // c) Tasa de Integridad Referencial: (Válidas / (Válidas + Cuarentena)) * 100
    const totalEventos = totalInteracciones + totalCuarentena;
    const tasaIntegridad = totalEventos > 0 
      ? Number(((totalInteracciones / totalEventos) * 100).toFixed(1)) 
      : 0;

    return res.status(200).json({
      ok: true,
      indicadores_matematicos: {
        engagement_rate: {
          valor: engagementRate,
          formula: 'ER = (Σ mensajes_30d + Σ reacciones_30d + interacciones_API_30d) / usuarios_totales',
          descripcion: 'Promedio de acciones sociales por miembro, incluyendo interacciones API de los últimos 30 días'
        },
        tasa_retencion: {
          valor: tasaRetencion,
          formula: 'TR = (Usuarios Activos / Total Usuarios) * 100',
          descripcion: 'Porcentaje de miembros activos sin riesgo de abandono'
        },
        tasa_integridad: {
          valor: tasaIntegridad,
          formula: 'TI = (Interacciones Válidas / Total Eventos Ingeridos) * 100',
          descripcion: 'Porcentaje de eventos que pasaron la validación referencial contra Turso SQL'
        },
        polaridad_global: {
          valor: Number(sentimientoPromedioInteracciones.toFixed(3)),
          formula: 'S̄ = (1/N) * Σ sentimiento_i',
          descripcion: 'Índice general de satisfacción emocional en rango [-1.0, 1.0]'
        }
      },
      kpis_historicos: {
        usuarios_totales: uStats.total_usuarios,
        usuarios_activos: uStats.activos,
        usuarios_en_riesgo: uStats.en_riesgo,
        usuarios_inactivos: uStats.inactivos,
        interacciones_validas: totalInteracciones,
        cuarentena_aislados: totalCuarentena,
        consentimiento_si: uStats.consentimiento_si,
        consentimiento_no: uStats.consentimiento_no
      },
      grafica_canales: {
        labels: Object.keys(canalesCount),
        data: Object.values(canalesCount)
      },
      grafica_sentimiento: {
        labels: ['Positivo (>0.1)', 'Neutro (-0.1 a 0.1)', 'Negativo (<-0.1)'],
        data: [positivos, neutros, negativos]
      },
      grafica_sentimiento_activos: {
        labels: ['Positivo (>0.1)', 'Neutro (-0.1 a 0.1)', 'Negativo (<-0.1)'],
        data: [positivosActivos, neutrosActivos, negativosActivos]
      },
      grafica_estatus: {
        labels: ['Activos', 'En Riesgo', 'Inactivos'],
        data: [uStats.activos, uStats.en_riesgo, uStats.inactivos]
      },
      grafica_actividad_30d: {
        labels: Array.from(actividadPorDia.keys()),
        data: Array.from(actividadPorDia.values())
      },
      grafica_tipos_interaccion: {
        labels: tiposInteraccion.map(([label]) => label),
        data: tiposInteraccion.map(([, total]) => total)
      },
      grafica_temas: {
        labels: temasInteraccion.map(([label]) => label),
        data: temasInteraccion.map(([, total]) => total)
      },
      mapa_calor: puntosMapa
    });

  } catch (error) {
    console.error('Error en GET /api/metricas/dashboard:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar las métricas analíticas del dashboard.'
    });
  }
});

module.exports = router;
