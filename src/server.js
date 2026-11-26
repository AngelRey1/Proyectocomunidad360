require('dotenv').config();
const express = require('express');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const turso = require('./db/turso');
const { ensureAdminSchema } = require('./db/admin-schema');
const { ensureAuthSessionSchema } = require('./db/auth-session');

const authRoutes = require('./routes/auth');
const usuariosRoutes = require('./routes/usuarios');
const interaccionesRoutes = require('./routes/interacciones');
const cuarentenaRoutes = require('./routes/cuarentena');
const metricasRoutes = require('./routes/metricas');
const {
  validarTokenSesion,
  leerCookie,
  verificarSesionDashboard,
  verificarToken
} = require('./middlewares/auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 4000;

// Middlewares globales
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Compartir la instancia de Socket.io con las rutas de Express
app.set('io', io);

const publicDirectory = path.join(__dirname, '..', 'public');
app.get('/', (req, res) => res.redirect('/login.html'));
app.get(['/index.html', '/dashboard'], verificarSesionDashboard, (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(publicDirectory, 'index.html'));
});

// Rutas de la API REST
app.use('/api/auth', authRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/interacciones', interaccionesRoutes);
app.use('/api/cuarentena', cuarentenaRoutes);
app.use('/api/metricas', metricasRoutes);

// Endpoint de prueba de salud
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'COMMUNITY 360',
    timestamp: new Date().toISOString()
  });
});

// Endpoint protegido de ejemplo para validar el middleware en endpoints analíticos
app.get('/api/dashboard/protegido', verificarToken, (req, res) => {
  res.json({
    ok: true,
    mensaje: 'Has accedido a un endpoint protegido del Dashboard',
    usuario: {
      id: req.usuario.id,
      usuario: req.usuario.usuario,
      email: req.usuario.email,
      nombre: req.usuario.nombre,
      rol: req.usuario.rol
    }
  });
});

app.use(express.static(publicDirectory, { index: false }));

// Manejador de sockets para tiempo real (Fase 5)
io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token || leerCookie(socket.request.headers.cookie);
  if (!token) return next(new Error('Se requiere una sesión autenticada.'));

  try {
    socket.data.usuario = await validarTokenSesion(token);
    return next();
  } catch (error) {
    if (!['TokenExpiredError', 'TokenRevokedError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) {
      console.error('Error validando el WebSocket:', error);
    }
    return next(new Error('Sesión inválida o revocada.'));
  }
});

io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado a WebSocket: ${socket.id}`);
  socket.on('dashboard:subscribe', (solicitud) => {
    const vistasPermitidas = new Set(['dashboard', 'usuarios', 'interacciones', 'cuarentena']);
    const vista = solicitud?.vista;
    if (typeof vista !== 'string' || !vistasPermitidas.has(vista)) {
      socket.emit('dashboard:error', { mensaje: 'Vista de suscripción no válida.' });
      return;
    }
    for (const room of socket.rooms) {
      if (room.startsWith('vista:')) socket.leave(room);
    }
    socket.join(`vista:${vista}`);
    socket.emit('dashboard:suscrito', { vista });
  });
  socket.on('disconnect', (reason) => {
    console.log(`❌ Cliente desconectado: ${socket.id} (${reason})`);
  });
});

// Iniciar servidor solo si no se requiere como módulo
if (require.main === module) {
  if (!process.env.JWT_SECRET) throw new Error('Falta JWT_SECRET; el servidor no iniciará con un secreto predeterminado.');
  Promise.all([
    ensureAdminSchema(turso),
    ensureAuthSessionSchema(turso)
  ]).then(() => {
    server.listen(PORT, () => {
      console.log('=====================================================');
      console.log(`🌐 SERVIDOR COMMUNITY 360 ACTIVO EN EL PUERTO ${PORT}`);
      console.log(`👉 Iniciar sesión: http://localhost:${PORT}/login.html`);
      console.log(`👉 Dashboard:      http://localhost:${PORT}/index.html`);
      console.log('=====================================================');
    });
  }).catch(error => {
    console.error('No se pudo preparar el esquema de autenticación:', error);
    process.exitCode = 1;
  });
}

module.exports = { app, server, io };
