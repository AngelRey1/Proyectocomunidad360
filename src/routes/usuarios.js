const express = require('express');
const router = express.Router();
const turso = require('../db/turso');
const { verificarToken } = require('../middlewares/auth');

// Aplica autenticación obligatoria a todas las rutas de usuarios
router.use(verificarToken);

// GET /api/usuarios/kpis - Resumen consolidado para los paneles del dashboard
router.get('/kpis', async (req, res) => {
  try {
    const query = `
      SELECT 
        COUNT(*) as total_usuarios,
        SUM(CASE WHEN estatus = 'activo' THEN 1 ELSE 0 END) as total_activos,
        SUM(CASE WHEN estatus = 'en_riesgo' THEN 1 ELSE 0 END) as total_en_riesgo,
        SUM(CASE WHEN estatus = 'inactivo' THEN 1 ELSE 0 END) as total_inactivos,
        ROUND(AVG(sentimiento_promedio), 3) as sentimiento_global,
        SUM(mensajes_30d) as total_mensajes_mes,
        SUM(reacciones_30d) as total_reacciones_mes,
        SUM(CASE WHEN consentimiento_datos = 'si' THEN 1 ELSE 0 END) as con_consentimiento,
        SUM(CASE WHEN consentimiento_datos = 'no' THEN 1 ELSE 0 END) as sin_consentimiento
      FROM usuarios;
    `;
    const resultado = await turso.execute(query);
    return res.status(200).json({
      ok: true,
      datos: resultado.rows[0]
    });
  } catch (error) {
    console.error('Error en GET /api/usuarios/kpis:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar las métricas consolidadas de usuarios.'
    });
  }
});

// GET /api/usuarios - Listado paginado con filtros
router.get('/', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const { estatus, plataforma, search } = req.query;

    let condiciones = [];
    let args = [];

    if (estatus) {
      condiciones.push('estatus = ?');
      args.push(estatus.trim());
    }

    if (plataforma) {
      condiciones.push('plataforma_principal = ?');
      args.push(plataforma.trim());
    }

    if (search) {
      condiciones.push('(alias LIKE ? OR id_usuario LIKE ?)');
      args.push(`%${search.trim()}%`);
      args.push(`%${search.trim()}%`);
    }

    const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';

    // Consulta de conteo total para paginación
    const countSql = `SELECT COUNT(*) as total FROM usuarios ${whereClause};`;
    const countRes = await turso.execute({ sql: countSql, args });
    const total = countRes.rows[0].total;

    // Consulta de datos
    const dataSql = `
      SELECT 
        id_usuario, alias, fecha_ingreso, zona_horaria, rango_edad,
        especie_fursona, interes_principal, plataforma_principal,
        es_artista, mensajes_30d, reacciones_30d, eventos_asistidos,
        comisiones_compradas, sentimiento_promedio, ultima_actividad,
        estatus, consentimiento_datos
      FROM usuarios
      ${whereClause}
      ORDER BY id_usuario ASC
      LIMIT ? OFFSET ?;
    `;
    const dataRes = await turso.execute({
      sql: dataSql,
      args: [...args, limit, offset]
    });

    return res.status(200).json({
      ok: true,
      paginacion: {
        total,
        page,
        limit,
        total_paginas: Math.ceil(total / limit)
      },
      usuarios: dataRes.rows
    });
  } catch (error) {
    console.error('Error en GET /api/usuarios:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al consultar la lista de usuarios.'
    });
  }
});

// GET /api/usuarios/:id - Obtener un usuario por su ID
router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id.trim();
    const resultado = await turso.execute({
      sql: 'SELECT * FROM usuarios WHERE id_usuario = ?;',
      args: [id]
    });

    if (resultado.rows.length === 0) {
      return res.status(404).json({
        ok: false,
        mensaje: `Usuario con ID '${id}' no encontrado en el padrón.`
      });
    }

    return res.status(200).json({
      ok: true,
      usuario: resultado.rows[0]
    });
  } catch (error) {
    console.error(`Error en GET /api/usuarios/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar el detalle del usuario.'
    });
  }
});

module.exports = router;
