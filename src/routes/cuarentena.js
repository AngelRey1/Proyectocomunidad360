const express = require('express');
const router = express.Router();
const { colCuarentena } = require('../db/astra');
const { verificarToken } = require('../middlewares/auth');

router.use(verificarToken);

// GET /api/cuarentena - Listado de registros aislados en cuarentena
router.get('/', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const { canal, motivo } = req.query;

    const filtro = {};
    if (canal) filtro.canal = canal.trim();
    if (motivo) filtro['auditoria_cuarentena.motivo_rechazo'] = motivo.trim();

    const cursor = colCuarentena.find(filtro, {
      limit: limit + 1,
      skip,
      sort: { timestamp_evento: -1 }
    });
    const resultados = await cursor.toArray();
    const hayMas = resultados.length > limit;
    const cuarentena = hayMas ? resultados.slice(0, limit) : resultados;

    return res.status(200).json({
      ok: true,
      total_retornados: cuarentena.length,
      pagina: page,
      limite: limit,
      hay_mas: hayMas,
      cuarentena
    });
  } catch (error) {
    console.error('Error en GET /api/cuarentena:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar los registros de cuarentena en Astra DB.'
    });
  }
});

// GET /api/cuarentena/:id - Detalle de un registro de cuarentena
router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id.trim();
    const doc = await colCuarentena.findOne({ _id: id });

    if (!doc) {
      return res.status(404).json({
        ok: false,
        mensaje: `Registro de cuarentena con ID '${id}' no encontrado.`
      });
    }

    return res.status(200).json({
      ok: true,
      registro: doc
    });
  } catch (error) {
    console.error(`Error en GET /api/cuarentena/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar el detalle de cuarentena.'
    });
  }
});

// DELETE /api/cuarentena/:id - Eliminar o subsanar un registro de cuarentena
router.delete('/:id', async (req, res) => {
  try {
    const id = req.params.id.trim();
    const resultado = await colCuarentena.deleteOne({ _id: id });

    if (resultado.deletedCount === 0) {
      return res.status(404).json({
        ok: false,
        mensaje: `No se encontró el registro '${id}' para eliminar.`
      });
    }

    // Emisión en tiempo real por WebSockets (Fase 5)
    const io = req.app.get('io');
    if (io) {
      io.emit('cuarentena:eliminada', { _id: id });
    }

    return res.status(200).json({
      ok: true,
      mensaje: `Registro de cuarentena '${id}' eliminado con éxito tras auditoría.`
    });
  } catch (error) {
    console.error(`Error en DELETE /api/cuarentena/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al eliminar el registro de cuarentena.'
    });
  }
});

module.exports = router;
