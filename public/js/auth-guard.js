// auth-guard.js - Guardián de protección de rutas para el Dashboard
(function () {
  fetch('/api/auth/perfil', {
    method: 'GET',
    credentials: 'same-origin'
  })
  .then(res => {
    if (!res.ok) {
      throw new Error('Sesión no autorizada');
    }
    return res.json();
  })
  .then(data => {
    if (data.usuario) {
      window.community360Profile = data.usuario;
      window.dispatchEvent(new CustomEvent('community360:profile', { detail: data.usuario }));
    }
  })
  .catch(() => {
    localStorage.removeItem('community360_token');
    localStorage.removeItem('community360_usuario');
    window.location.replace('/login.html');
  });
})();

// Función global para Cierre de Sesión
async function cerrarSesion() {
  try {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin'
    });
    if (!response.ok) {
      const resultado = await response.json();
      throw new Error(resultado.mensaje || 'El servidor no pudo revocar la sesión.');
    }
  } catch (err) {
    console.error('Error notificando logout al servidor:', err);
  } finally {
    localStorage.removeItem('community360_token');
    localStorage.removeItem('community360_usuario');
    window.location.replace('/login.html');
  }
}
