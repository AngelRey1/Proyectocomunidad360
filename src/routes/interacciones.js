const express = require('express');
const router = express.Router();
const { colInteracciones, colCuarentena } = require('../db/astra');
const turso = require('../db/turso');
const { verificarToken } = require('../middlewares/auth');
const { resolverCoordenadas } = require('../utils/geografia');

router.use(verificarToken);

function validarTexto(valor, campo, maxLength, permitirNulo = false) {
  if (valor === undefined) return { ok: true, valor: undefined };
  if (valor === null && permitirNulo) return { ok: true, valor: null };
  if (typeof valor !== 'string') {
    return { ok: false, mensaje: `"${campo}" debe ser texto${permitirNulo ? ' o null' : ''}.` };
  }
  if (valor.length > maxLength) {
    return { ok: false, mensaje: `"${campo}" no puede superar ${maxLength} caracteres.` };
  }
  return { ok: true, valor: valor.trim() };
}

function validarSentimiento(valor) {
  if (valor === undefined) return { ok: true, valor: 0 };
  const numero = typeof valor === 'number'
    ? valor
    : (typeof valor === 'string' && valor.trim() ? Number(valor) : NaN);
  if (!Number.isFinite(numero) || numero < -1 || numero > 1) {
    return { ok: false, mensaje: '"sentimiento" debe ser un número entre -1 y 1.' };
  }
  return { ok: true, valor: numero };
}

function validarEtiquetas(valor) {
  if (valor === undefined || valor === null || valor === '') {
    return { ok: true, valor: [] };
  }
  const etiquetas = typeof valor === 'string'
    ? valor.split('|')
    : (Array.isArray(valor) ? valor : null);
  if (!etiquetas || etiquetas.length > 20 || etiquetas.some(etiqueta => typeof etiqueta !== 'string')) {
    return { ok: false, mensaje: '"etiquetas" debe ser texto separado por | o una lista de hasta 20 textos.' };
  }
  const normalizadas = etiquetas.map(etiqueta => etiqueta.trim()).filter(Boolean);
  if (normalizadas.some(etiqueta => etiqueta.length > 40)) {
    return { ok: false, mensaje: 'Cada etiqueta debe tener como máximo 40 caracteres.' };
  }
  return { ok: true, valor: normalizadas };
}

// GET /api/interacciones - Listado con filtros en Astra DB
router.get('/', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;
    const { canal, tipo, tema, id_usuario } = req.query;

    const filtro = {};
    if (canal) filtro.canal = canal.trim();
    if (tipo) filtro.tipo = tipo.trim();
    if (tema) filtro.tema = tema.trim();
    if (id_usuario) filtro.id_usuario = id_usuario.trim();

    const cursor = colInteracciones.find(filtro, {
      limit: limit + 1,
      skip,
      sort: { timestamp: -1 }
    });
    const resultados = await cursor.toArray();
    const hayMas = resultados.length > limit;
    const interacciones = hayMas ? resultados.slice(0, limit) : resultados;

    return res.status(200).json({
      ok: true,
      total_retornados: interacciones.length,
      pagina: page,
      limite: limit,
      hay_mas: hayMas,
      interacciones
    });
  } catch (error) {
    console.error('Error en GET /api/interacciones:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar las interacciones en Astra DB.'
    });
  }
});

// GET /api/interacciones/:id - Detalle de una interacción por ID
router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id.trim();
    const doc = await colInteracciones.findOne({ _id: id });

    if (!doc) {
      return res.status(404).json({
        ok: false,
        mensaje: `Interacción con ID '${id}' no encontrada en Astra DB.`
      });
    }

    return res.status(200).json({
      ok: true,
      interaccion: doc
    });
  } catch (error) {
    console.error(`Error en GET /api/interacciones/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al consultar el detalle de la interacción.'
    });
  }
});

// POST /api/interacciones - Registrar una nueva interacción con validación y lógica híbrida
router.post('/', async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ ok: false, mensaje: 'El cuerpo debe ser un objeto JSON.' });
    }

    const {
      id_usuario,
      canal,
      tipo,
      texto,
      tema,
      sentimiento,
      idioma,
      pais,
      estado,
      ciudad,
      dispositivo,
      etiquetas
    } = req.body;

    const idUsuarioValidado = validarTexto(id_usuario, 'id_usuario', 80);
    const canalValidado = validarTexto(canal, 'canal', 40);
    const tipoValidado = validarTexto(tipo, 'tipo', 40);
    if (!idUsuarioValidado.ok || !canalValidado.ok || !tipoValidado.ok ||
        !idUsuarioValidado.valor || !canalValidado.valor || !tipoValidado.valor) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Se requieren id_usuario, canal y tipo como textos no vacíos.'
      });
    }

    const canalesValidos = ['Telegram', 'Facebook', 'Instagram', 'TikTok', 'Twitter/X', 'Discord'];
    const canalNormalizado = canalValidado.valor;
    if (!canalesValidos.includes(canalNormalizado)) {
      return res.status(400).json({
        ok: false,
        mensaje: `Canal inválido. Canales soportados: ${canalesValidos.join(', ')}.`
      });
    }

    const validacionesTexto = [
      validarTexto(texto, 'texto', 5000, true),
      validarTexto(tema, 'tema', 120),
      validarTexto(idioma, 'idioma', 20),
      validarTexto(pais, 'pais', 100),
      validarTexto(estado, 'estado', 100),
      validarTexto(ciudad, 'ciudad', 100),
      validarTexto(dispositivo, 'dispositivo', 80)
    ];
    const textoInvalido = validacionesTexto.find(validacion => !validacion.ok);
    const sentimientoValidado = validarSentimiento(sentimiento);
    const etiquetasValidadas = validarEtiquetas(etiquetas);
    if (textoInvalido || !sentimientoValidado.ok || !etiquetasValidadas.ok) {
      return res.status(400).json({
        ok: false,
        mensaje: textoInvalido?.mensaje || sentimientoValidado.mensaje || etiquetasValidadas.mensaje
      });
    }
    const [textoValidado, temaValidado, idiomaValidado, paisValidado, estadoValidado, ciudadValidada, dispositivoValidado] = validacionesTexto;
    const idUsuario = idUsuarioValidado.valor;
    const canalLimpio = canalValidado.valor;
    const tipoLimpio = tipoValidado.valor;
    const tagsArray = etiquetasValidadas.valor;

    const idInteraccion = `I_${Date.now()}`;
    const timestamp = new Date().toISOString();

    // 2. Comprobación cruzada en Turso SQL (Integridad Lógica)
    const usuarioCheck = await turso.execute({
      sql: 'SELECT id_usuario, consentimiento_datos FROM usuarios WHERE id_usuario = ?;',
      args: [idUsuario]
    });

    // Caso A: El usuario NO existe en Turso -> Se aísla en Cuarentena
    if (usuarioCheck.rows.length === 0) {
      const docCuarentena = {
        _id: idInteraccion,
        id_usuario_origen: idUsuario,
        timestamp_evento: timestamp,
        canal: canalLimpio,
        tipo: tipoLimpio,
        texto: textoValidado.valor || null,
        tema: temaValidado.valor || 'general',
        sentimiento: sentimientoValidado.valor,
        idioma: idiomaValidado.valor || 'es',
        dispositivo: dispositivoValidado.valor || 'Web',
        etiquetas: tagsArray,
        auditoria_cuarentena: {
          motivo_rechazo: 'ID_USUARIO_INEXISTENTE',
          descripcion: `La interacción fue interceptada porque el id_usuario '${idUsuario}' no existe en Turso SQL.`,
          fecha_procesamiento: timestamp
        }
      };

      await colCuarentena.insertOne(docCuarentena);

      // Emisión en tiempo real por WebSockets (Fase 5)
      const io = req.app.get('io');
      if (io) {
        io.emit('cuarentena:nueva', docCuarentena);
      }

      return res.status(202).json({
        ok: true,
        cuarentena: true,
        mensaje: 'Interacción aislada en Cuarentena: El usuario no existe en el padrón maestro.',
        documento: docCuarentena
      });
    }

    // Caso B: El usuario SÍ existe en Turso -> Se inserta en interacciones_1000
    const usuario = usuarioCheck.rows[0];
    const docInteraccion = {
      _id: idInteraccion,
      id_usuario: idUsuario,
      timestamp,
      fuente_registro: 'api',
      canal: canalLimpio,
      tipo: tipoLimpio,
      texto: tipoLimpio === 'reaccion' ? null : (textoValidado.valor || null),
      tema: temaValidado.valor || 'general',
      sentimiento: sentimientoValidado.valor,
      idioma: idiomaValidado.valor || 'es',
      dispositivo: dispositivoValidado.valor || 'Web',
      metricas: {
        longitud_texto: textoValidado.valor ? textoValidado.valor.length : 0,
        reacciones_recibidas: 0
      },
      etiquetas: tagsArray
    };

    // Regla de privacidad: Solo adjuntar ubicación si dio consentimiento explícito
    if (usuario.consentimiento_datos === 'si' && paisValidado.valor) {
      docInteraccion.ubicacion = {
        pais: paisValidado.valor,
        estado: estadoValidado.valor || '',
        ciudad: ciudadValidada.valor || ''
      };
    }

    await colInteracciones.insertOne(docInteraccion);

    // Emisión en tiempo real por WebSockets (Fase 5)
    const io = req.app.get('io');
    if (io) {
      const eventoInteraccion = { ...docInteraccion };
      if (docInteraccion.ubicacion) {
        const coordenadas = resolverCoordenadas(
          docInteraccion.ubicacion.ciudad,
          docInteraccion.ubicacion.pais
        );
        if (coordenadas) eventoInteraccion.coordenadas_mapa = coordenadas;
      }
      io.emit('interaccion:nueva', eventoInteraccion);
    }

    return res.status(201).json({
      ok: true,
      mensaje: 'Interacción registrada exitosamente en Astra DB.',
      documento: docInteraccion
    });

  } catch (error) {
    console.error('Error en POST /api/interacciones:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al registrar la interacción.'
    });
  }
});

// PUT reemplaza los campos editables; PATCH actualiza solo los enviados.
async function actualizarInteraccion(req, res, exigirRepresentacionCompleta) {
  try {
    const id = req.params.id.trim();
    if (!id) {
      return res.status(400).json({ ok: false, mensaje: 'El ID de interacción no puede estar vacío.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ ok: false, mensaje: 'El cuerpo debe ser un objeto JSON.' });
    }

    const camposEditables = ['texto', 'tema', 'sentimiento', 'etiquetas'];
    if (
      exigirRepresentacionCompleta &&
      camposEditables.some(campo => !Object.prototype.hasOwnProperty.call(req.body, campo))
    ) {
      return res.status(400).json({
        ok: false,
        mensaje: 'PUT requiere enviar los campos texto, tema, sentimiento y etiquetas.'
      });
    }

    const { texto, tema, sentimiento, etiquetas } = req.body;

    const actualizacion = {};
    const textoValidado = validarTexto(texto, 'texto', 5000, true);
    const temaValidado = validarTexto(tema, 'tema', 120);
    const sentimientoValidado = validarSentimiento(sentimiento);
    const etiquetasValidadas = validarEtiquetas(etiquetas);
    const validacionInvalida = [textoValidado, temaValidado, sentimientoValidado, etiquetasValidadas]
      .find(validacion => !validacion.ok);
    if (validacionInvalida) {
      return res.status(400).json({ ok: false, mensaje: validacionInvalida.mensaje });
    }
    if (texto !== undefined) actualizacion.texto = textoValidado.valor;
    if (tema !== undefined) actualizacion.tema = temaValidado.valor;
    if (sentimiento !== undefined) actualizacion.sentimiento = sentimientoValidado.valor;
    if (etiquetas !== undefined) actualizacion.etiquetas = etiquetasValidadas.valor;

    if (Object.keys(actualizacion).length === 0) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Debe proporcionar al menos un campo para actualizar (texto, tema, sentimiento, etiquetas).'
      });
    }

    const resultado = await colInteracciones.findOneAndUpdate(
      { _id: id },
      { $set: actualizacion },
      { returnDocument: 'after' }
    );

    if (!resultado) {
      return res.status(404).json({
        ok: false,
        mensaje: `Interacción '${id}' no encontrada en Astra DB.`
      });
    }

    // Emisión en tiempo real por WebSockets
    const io = req.app.get('io');
    if (io) {
      io.emit('interaccion:modificada', resultado);
    }

    return res.status(200).json({
      ok: true,
      mensaje: `Interacción '${id}' modificada exitosamente.`,
      documento: resultado
    });
  } catch (error) {
    console.error(`Error en ${req.method} /api/interacciones/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al modificar la interacción.'
    });
  }
}

router.patch('/:id', (req, res) => actualizarInteraccion(req, res, false));
router.put('/:id', (req, res) => actualizarInteraccion(req, res, true));

// DELETE /api/interacciones/:id - Eliminar una interacción (Postman)
router.delete('/:id', async (req, res) => {
  try {
    const id = req.params.id.trim();
    if (!id) {
      return res.status(400).json({ ok: false, mensaje: 'El ID de interacción no puede estar vacío.' });
    }
    const resultado = await colInteracciones.deleteOne({ _id: id });

    if (resultado.deletedCount === 0) {
      return res.status(404).json({
        ok: false,
        mensaje: `Interacción '${id}' no encontrada para eliminar.`
      });
    }

    // Emisión en tiempo real por WebSockets
    const io = req.app.get('io');
    if (io) {
      io.emit('interaccion:eliminada', { _id: id });
    }

    return res.status(200).json({
      ok: true,
      mensaje: `Interacción '${id}' eliminada exitosamente de Astra DB.`
    });
  } catch (error) {
    console.error(`Error en DELETE /api/interacciones/${req.params.id}:`, error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error al eliminar la interacción.'
    });
  }
});

module.exports = router;
