const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const turso = require('../db/turso');
const AUTH_COOKIE = 'community360_session';
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('Falta la variable JWT_SECRET en el entorno.');
}

function leerCookie(cookieHeader, name = AUTH_COOKIE) {
  const cookie = (cookieHeader || '').split(';').map(value => value.trim())
    .find(value => value.startsWith(`${name}=`));
  if (!cookie) return null;

  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return null;
  }
}

function extraerToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const partes = authHeader.split(' ');
    if (partes.length === 2 && partes[0] === 'Bearer') return partes[1];
    return null;
  }
  return leerCookie(req.headers.cookie);
}

function configurarCookieSesion(res, token) {
  const expiraEn = jwt.decode(token)?.exp;
  const maxAge = Math.max(0, (Number(expiraEn) * 1000) - Date.now());
  const atributos = [
    `${AUTH_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAge / 1000)}`
  ];
  if (process.env.NODE_ENV === 'production') atributos.push('Secure');
  res.setHeader('Set-Cookie', atributos.join('; '));
}

function limpiarCookieSesion(res) {
  const atributos = [
    `${AUTH_COOKIE}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (process.env.NODE_ENV === 'production') atributos.push('Secure');
  res.setHeader('Set-Cookie', atributos.join('; '));
}

function crearTokenSesion(payload, expiresIn) {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn,
    jwtid: randomUUID()
  });
}

async function validarTokenSesion(token) {
  const payload = jwt.verify(token, JWT_SECRET);
  if (!payload.jti) {
    throw new jwt.JsonWebTokenError('El token no contiene identificador de sesión.');
  }

  const resultado = await turso.execute({
    sql: 'SELECT 1 FROM jwt_revocations WHERE jti = ? AND expires_at > ? LIMIT 1;',
    args: [payload.jti, Math.floor(Date.now() / 1000)]
  });
  if (resultado.rows.length > 0) {
    const error = new Error('La sesión fue revocada.');
    error.name = 'TokenRevokedError';
    throw error;
  }

  return payload;
}

function responderTokenInvalido(error, res) {
  limpiarCookieSesion(res);
  if (error.name === 'TokenExpiredError' || error.name === 'TokenRevokedError') {
    return res.status(401).json({
      ok: false,
      mensaje: 'La sesión expiró o fue cerrada. Inicia sesión nuevamente.'
    });
  }
  if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
    return res.status(403).json({
      ok: false,
      mensaje: 'Token inválido o manipulado. Acceso denegado.'
    });
  }
  console.error('Error al validar el estado de la sesión:', error);
  return res.status(503).json({
    ok: false,
    mensaje: 'No se pudo validar la sesión con el servicio de autenticación.'
  });
}

async function verificarToken(req, res, next) {
  const token = extraerToken(req);
  if (!token) {
    return res.status(401).json({
      ok: false,
      mensaje: 'Acceso no autorizado: se requiere una sesión o un Bearer token válido.'
    });
  }

  try {
    req.usuario = await validarTokenSesion(token);
    req.tokenSesion = token;
    return next();
  } catch (error) {
    return responderTokenInvalido(error, res);
  }
}

async function verificarSesionDashboard(req, res, next) {
  const token = leerCookie(req.headers.cookie);
  if (!token) return res.redirect('/login.html');

  try {
    req.usuario = await validarTokenSesion(token);
    return next();
  } catch (error) {
    if (['TokenExpiredError', 'TokenRevokedError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) {
      limpiarCookieSesion(res);
      return res.redirect('/login.html');
    }
    console.error('Error validando el acceso al dashboard:', error);
    return res.status(503).send('No se pudo validar la sesión. Inténtalo nuevamente.');
  }
}

module.exports = {
  AUTH_COOKIE,
  configurarCookieSesion,
  crearTokenSesion,
  extraerToken,
  limpiarCookieSesion,
  leerCookie,
  validarTokenSesion,
  verificarSesionDashboard,
  verificarToken
};
