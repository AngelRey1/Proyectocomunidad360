const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const turso = require('../db/turso');
const {
  configurarCookieSesion,
  crearTokenSesion,
  limpiarCookieSesion,
  verificarToken
} = require('../middlewares/auth');

// POST /api/auth/login - Inicio de sesión seguro
router.post('/login', async (req, res) => {
  try {
    const { identificador, usuario, email, password } = req.body;
    const loginIdentifier = typeof identificador === 'string'
      ? identificador
      : (typeof usuario === 'string' && usuario.trim() ? usuario : email);

    if (
      typeof loginIdentifier !== 'string' || !loginIdentifier.trim() ||
      typeof password !== 'string' || !password
    ) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Por favor, proporcione usuario o correo y contraseña.'
      });
    }

    const identificadorNormalizado = loginIdentifier.trim().toLowerCase();
    const campoIdentificador = identificadorNormalizado.includes('@') ? 'email' : 'usuario';

    const resultado = await turso.execute({
      sql: `SELECT id, usuario, email, password_hash, nombre, rol FROM administradores WHERE ${campoIdentificador} = ?;`,
      args: [identificadorNormalizado]
    });

    if (resultado.rows.length === 0) {
      // Mensaje genérico para evitar enumeración de usuarios
      return res.status(401).json({
        ok: false,
        mensaje: 'Credenciales inválidas. Verifique su usuario o correo y contraseña.'
      });
    }

    const admin = resultado.rows[0];

    // Comparación segura con Bcrypt
    const passwordValido = await bcrypt.compare(password, admin.password_hash);
    if (!passwordValido) {
      return res.status(401).json({
        ok: false,
        mensaje: 'Credenciales inválidas. Verifique su usuario o correo y contraseña.'
      });
    }

    const expiresIn = process.env.JWT_EXPIRES_IN || '8h';
    const token = crearTokenSesion({
      id: admin.id,
      usuario: admin.usuario,
      email: admin.email,
      nombre: admin.nombre,
      rol: admin.rol
    }, expiresIn);
    const esDashboard = req.get('x-auth-client') === 'dashboard';
    if (esDashboard) configurarCookieSesion(res, token);

    const respuesta = {
      ok: true,
      mensaje: 'Autenticación exitosa',
      usuario: {
        id: admin.id,
        usuario: admin.usuario,
        email: admin.email,
        nombre: admin.nombre,
        rol: admin.rol
      }
    };
    if (!esDashboard) respuesta.token = token;
    return res.status(200).json(respuesta);

  } catch (error) {
    console.error('Error en /api/auth/login:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno del servidor durante la autenticación.'
    });
  }
});

// GET /api/auth/perfil - Ruta protegida para validar sesión activa
router.get('/perfil', verificarToken, (req, res) => {
  return res.status(200).json({
    ok: true,
    mensaje: 'Sesión activa y válida',
    usuario: {
      id: req.usuario.id,
      usuario: req.usuario.usuario,
      email: req.usuario.email,
      nombre: req.usuario.nombre,
      rol: req.usuario.rol
    }
  });
});

router.post('/logout', verificarToken, async (req, res) => {
  try {
    const expiraEn = Number(req.usuario.exp);
    await turso.execute({
      sql: 'INSERT OR IGNORE INTO jwt_revocations (jti, expires_at) VALUES (?, ?);',
      args: [req.usuario.jti, expiraEn]
    });
    limpiarCookieSesion(res);
    return res.status(200).json({
      ok: true,
      mensaje: 'Sesión cerrada y token revocado correctamente.'
    });
  } catch (error) {
    limpiarCookieSesion(res);
    console.error('Error en POST /api/auth/logout:', error);
    return res.status(500).json({
      ok: false,
      mensaje: 'No se pudo completar el cierre de sesión en el servidor.'
    });
  }
});

module.exports = router;
