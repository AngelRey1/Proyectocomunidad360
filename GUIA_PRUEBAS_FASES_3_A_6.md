# Guía de pruebas de Community 360 — Fases 3 a 6

Esta guía sirve como bitácora operativa para probar autenticación, API REST, WebSockets y dashboard. Es una guía de ejecución; **no afirma que las pruebas contra la nube o el despliegue ya hayan sido realizadas**. Registra fecha, entorno, resultado HTTP y captura de cada prueba cuando la ejecutes.

## 0. Antes de probar: seguridad y datos

1. Siempre que sea posible, usa bases de datos de desarrollo o una copia aislada de las bases cloud.
2. Aunque Postman apunte a `localhost`, el backend usa las conexiones definidas en `.env`; por tanto, una prueba local puede escribir en las bases cloud reales.
3. Las altas de interacciones y cuarentena escriben documentos. Captura la evidencia antes de ejecutar la limpieza indicada más adelante.
4. No ejecutes `npm run etl` ni `node scripts/test_api.js` contra la base final: el ETL vacía colecciones/tablas antes de volver a cargar y el script de API puede dejar datos de prueba.
5. No incluyas contraseñas, JWT, tokens de Astra/Turso ni claves CARTO en capturas o documentación pública.
6. El dashboard usado para probar la integración debe servirse desde el backend (`http://localhost:4000` en local), no desde el preview estático `http://127.0.0.1:8767`.

## 1. Configuración local del servidor

Desde PowerShell, en la raíz del proyecto:

```powershell
if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
} else {
  Write-Output ".env ya existe; se conserva sin cambios."
}
```

Completa `.env` localmente. **No compartas ni pegues su contenido**:

| Variable | Uso |
|---|---|
| `PORT` | Puerto HTTP; localmente puede ser `4000`. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Conexión al padrón SQL, administradores y sesiones revocadas. |
| `ASTRA_DB_API_ENDPOINT`, `ASTRA_DB_APPLICATION_TOKEN`, `ASTRA_DB_KEYSPACE` | Conexión a interacciones y cuarentena NoSQL. |
| `JWT_SECRET` | Secreto largo y aleatorio requerido para iniciar el servidor. |
| `JWT_EXPIRES_IN` | Vigencia del token, por ejemplo `8h`. |
| `CARTO_API_KEY` | Clave de teselas; necesaria para que el endpoint de configuración del mapa responda con configuración. |
| `NODE_ENV` | Configura `production` en el hosting para que la cookie de sesión incluya `Secure`. |
| `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ADMIN_ROLE` | Datos del administrador que inicializa `scripts/seed_admin.js`. |

Puedes generar un secreto para `JWT_SECRET` con:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

La cuenta docente debe existir en Turso. Si aún no existe, configura en `.env` sus datos exactos de la rúbrica y ejecuta:

```powershell
node scripts/seed_admin.js
```

El script genera el hash con bcrypt y hace *upsert* por correo; si el correo ya existe, actualiza sus datos y contraseña. Confirma que el `.env` apunta al entorno correcto antes de ejecutarlo. No añadas la contraseña a esta guía ni a capturas.

Inicia el servidor:

```powershell
npm start
```

Abre `http://localhost:4000/login.html`, inicia sesión y deja la pestaña del dashboard abierta durante las pruebas de WebSockets. El dashboard se protege en el servidor; una pestaña abierta directamente desde `8767` no demuestra la conexión al Socket.IO del backend.

## 2. Postman: colección importable o peticiones individuales

Puedes importar la colección preparada o crear cada petición manualmente. Importar los archivos **no envía solicitudes ni cambia datos**; solo ejecutar una petición o el Runner se comunica con el backend.

### 2.1 Importar la colección preparada

1. En Postman, pulsa **Import** y selecciona `postman_collection_community360_fases_3_a_6.json` desde la carpeta raíz del proyecto.
2. Repite **Import** y selecciona `postman_environment_community360_local.json`.
3. En el selector de entorno, activa **Community360 Local**.
4. Abre el entorno y completa localmente `adminIdentifier`, `adminPassword` y `idUsuarioConsentido`. Para este último, usa un `id_usuario` existente cuyo `consentimiento_datos` sea `si`. No compartas la contraseña ni exportes el entorno con valores secretos.
5. El entorno ya apunta a `http://localhost:4000/api`. La colección guarda el token y los IDs creados durante la ejecución.
6. La colección está agrupada en `Fase 3`, `Fase 4`, `Fase 5-6 En vivo` y `Cierre`. Para probar cambios WebSocket, abre también el dashboard servido por el backend.

**Precaución:** `Fase 4` contiene consultas de solo lectura. `Fase 5-6 En vivo` crea, modifica y elimina registros de prueba; `Cierre` revoca el token y registra esa revocación en Turso. No ejecutes esas carpetas contra datos reales hasta confirmar que el backend apunta al entorno de prueba y que la cuenta elegida tiene consentimiento. Aunque la URL diga `localhost`, el backend podría conectarse a bases cloud configuradas en `.env`.

### 2.2 Enviar peticiones individuales

Para cada prueba:

1. Pulsa **New → HTTP Request**.
2. Selecciona el método indicado en el paso.
3. Copia la URL completa que aparece en esta guía.
4. Para cuerpos JSON, abre **Body → raw → JSON** y pega el objeto completo.
5. En las rutas protegidas, pega el token obtenido en el login en **Authorization → Bearer Token**. No guardes ni compartas ese token.
6. Envía cada petición por separado. Los IDs que genera el servidor se copian manualmente de la respuesta y se pegan al final de la URL de la siguiente prueba.

Las URLs de esta guía apuntan al backend local: `http://localhost:4000`. Para probar el despliegue, sustituye ese origen por el dominio HTTPS real del backend en cada URL. No uses el preview `127.0.0.1:8767`.

## 3. Fase 3 — Autenticación

### 3.1 Login correcto

En Postman crea una petición **POST** con esta URL:

`http://localhost:4000/api/auth/login`

Selecciona **No Auth**, añade `Content-Type: application/json` y pega este body. La cuenta debe existir previamente en Turso:

```json
{
  "email": "lizandro.reyes@utmetropolitana.edu.mx",
  "password": "ESCRIBE_AQUI_LA_CONTRASENA_CONFIGURADA"
}
```

Reemplaza el texto de `password` en Postman por la contraseña ya configurada para esa cuenta; no la compartas ni la guardes en la guía. Para usar otro administrador, cambia el correo por uno que ya exista en Turso. El login no crea cuentas.

Esperado: **200**, `ok: true`, usuario autenticado y `token` en el JSON. Copia el token solo para usarlo manualmente en las siguientes peticiones.

### 3.2 Validaciones de login

Repite **POST** a `http://localhost:4000/api/auth/login`:

- Contraseña incorrecta: pega este body; esperado **401** y mensaje genérico de credenciales inválidas:

```json
{
  "email": "lizandro.reyes@utmetropolitana.edu.mx",
  "password": "ESTA_NO_ES_LA_CONTRASENA"
}
```

- Sin contraseña: pega `{"email":"lizandro.reyes@utmetropolitana.edu.mx"}`; esperado **400**.

No uses repetidamente intentos contra la cuenta docente durante una demostración; estas pruebas solo confirman los códigos y no deben revelar la contraseña.

### 3.3 Sesión y protección de endpoints

En cada petición protegida, configura **Authorization → Bearer Token** y pega manualmente el token del login:

| Método y URL | Esperado |
|---|---|
| `GET http://localhost:4000/api/auth/perfil` | **200**, sesión activa y perfil. |
| `GET http://localhost:4000/api/dashboard/protegido` | **200**, `ok: true`. |
| `GET http://localhost:4000/api/usuarios` sin Authorization | **401**. |
| `GET http://localhost:4000/api/interacciones` sin Authorization | **401**. |
| `GET http://localhost:4000/index.html` sin cookie, con redirecciones automáticas desactivadas | **302** a login. |

Para comprobar la cookie web, inicia sesión desde `http://localhost:4000/login.html`. El navegador debe abrir el dashboard y recibir una cookie `community360_session` con `HttpOnly`; el JWT no debe aparecer en el almacenamiento accesible a JavaScript.

### 3.4 Hash de contraseña

En la consola SQL de Turso, ejecuta una consulta que no muestre el hash completo:

```sql
SELECT usuario, email, substr(password_hash, 1, 7) AS hash_prefix
FROM administradores;
```

El prefijo debe corresponder al formato bcrypt (por ejemplo, `$2a$10$`). No captures ni publiques el hash completo.

### 3.5 Cierre y revocación

Hazlo al terminar las demás peticiones que dependan del token. Envía **POST** a `http://localhost:4000/api/auth/logout` con el mismo Bearer Token. Esperado: **200**.

Después envía **GET** a `http://localhost:4000/api/auth/perfil` con ese token: esperado **401** porque fue revocado. Inicia sesión de nuevo si vas a continuar.

## 4. Fase 4 — API REST

Todas estas rutas, excepto `GET /api/health` y `POST /api/auth/login`, requieren Bearer token. En Postman pega el token manualmente en **Authorization → Bearer Token**; no uses variables de Postman.

### 4.1 Rutas de consulta

Selecciona **GET** y pega la URL completa de cada fila. En las rutas protegidas, pega antes el JWT en **Authorization → Bearer Token**:

| Método y URL | Resultado esperado |
|---|---|
| `GET http://localhost:4000/api/health` | **200**, `status: "ok"`; no requiere token. |
| `GET http://localhost:4000/api/dashboard/protegido` | **200** con token y **401** sin token. |
| `GET http://localhost:4000/api/usuarios/kpis` | **200**, conteos desde Turso. |
| `GET http://localhost:4000/api/usuarios?page=1&limit=5` | **200**, usuarios y objeto `paginacion`. |
| `GET http://localhost:4000/api/usuarios?page=1&limit=5&estatus=en_riesgo&plataforma=Facebook&search=U000001` | **200**, ejemplo de filtros `estatus`, `plataforma` y `search` que coincide con el registro `U000001` del CSV. |
| `GET http://localhost:4000/api/usuarios/U000001` | **200** si ese ID está cargado; es el primer ID del CSV. Si no está, copia un `id_usuario` del listado y pégalo al final de la URL. |
| `GET http://localhost:4000/api/interacciones?page=1&limit=5` | **200**, lista de Astra con `pagina`, `limite` y `hay_mas`. |
| `GET http://localhost:4000/api/interacciones?page=1&limit=5&canal=Facebook&tipo=comentario&tema=musica&id_usuario=U000852` | **200**, ejemplo de filtros `canal`, `tipo`, `tema` e `id_usuario` que coincide con el registro `I0001825` del CSV. |
| `GET http://localhost:4000/api/interacciones/I0001825` | **200** si ese ID del CSV está cargado. Si responde 404, copia un `_id` de la respuesta del listado y úsalo en una URL nueva. |
| `GET http://localhost:4000/api/cuarentena?page=1&limit=5` | **200**, registros aislados y `hay_mas`. |
| `GET http://localhost:4000/api/cuarentena?page=1&limit=5&canal=Discord&motivo=ID_USUARIO_INEXISTENTE` | **200**, ejemplo de filtros `canal` y `motivo`. |
| `GET http://localhost:4000/api/metricas/dashboard` | **200**, indicadores, KPIs históricos, datos de gráficas y mapa. |
| `GET http://localhost:4000/api/metricas/map-config` | **200** si `CARTO_API_KEY` está configurada; **503** si falta. No muestres la clave de la respuesta en capturas. |

Para consultar un registro de cuarentena existente, copia su `_id` de `GET http://localhost:4000/api/cuarentena?page=1&limit=5` y crea otra petición GET pegando ese valor al final de `http://localhost:4000/api/cuarentena/`. Los `_id` de interacciones/cuarentena no son los `id_usuario`.

Opciones del padrón usadas por filtros:

- `estatus`: `activo`, `en_riesgo`, `inactivo`.
- `plataforma`: `Discord`, `Facebook`, `Instagram`, `Telegram`, `TikTok`, `Twitter/X`.
- `search`: texto libre que busca coincidencias en alias o `id_usuario`.
- Interacciones: `canal`, `tipo`, `tema` e `id_usuario`; los valores conocidos se listan en la tabla de campos del body.
- Cuarentena: `canal` y `motivo`; el motivo actual es `ID_USUARIO_INEXISTENTE`.

### 4.2 Crear una interacción válida y probar validación

Deja abierta la vista de dashboard/interacciones en el navegador. El ejemplo usa `U000001`, que en el CSV tiene `consentimiento_datos: "si"`. Primero confirma que existe con `GET http://localhost:4000/api/usuarios/U000001`.

Crea una petición **POST** a `http://localhost:4000/api/interacciones`. Usa **Authorization → Bearer Token**, pega el JWT del login, añade `Content-Type: application/json` y selecciona **Body → raw → JSON**:

```json
{
  "id_usuario": "U000001",
  "canal": "Telegram",
  "tipo": "mensaje",
  "texto": "Prueba controlada desde Postman para verificar el dashboard en tiempo real.",
  "tema": "musica",
  "sentimiento": 0.7,
  "idioma": "es",
  "pais": "México",
  "estado": "Yucatán",
  "ciudad": "Mérida",
  "dispositivo": "Android",
  "etiquetas": ["arte", "musica", "aviso"]
}
```

Esperado: **201** y un `documento._id` nuevo. Anota exactamente el `_id`; lo pegarás al final de las URLs de PUT, PATCH y DELETE. Si `U000001` no existe en la base conectada, selecciona un usuario existente con `consentimiento_datos: "si"` y cambia el valor `id_usuario` del body.

#### Campos y opciones del body

| Campo | Requisito/valores válidos |
|---|---|
| `id_usuario` | Obligatorio: ID existente en usuarios, por ejemplo `U000001`. Un ID inexistente se envía a cuarentena. |
| `canal` | Obligatorio; debe coincidir exactamente con uno de: `Telegram`, `Facebook`, `Instagram`, `TikTok`, `Twitter/X`, `Discord`. |
| `tipo` | Obligatorio. Tipos presentes en el CSV: `comentario`, `mensaje`, `reaccion`, `respuesta_encuesta`, `rsvp_evento`. |
| `texto` | Opcional, texto de hasta 5000 caracteres; puede ser `null`. |
| `tema` | Opcional, texto de hasta 120 caracteres. Temas del CSV: `arte_comisiones`, `eventos_convenciones`, `fursuits`, `memes_humor`, `musica`, `reglas_moderacion`, `seguridad_privacidad`, `videojuegos`. También se puede enviar un tema propio corto, como `prueba_postman`. |
| `sentimiento` | Opcional; número de `-1` a `1`. Si se omite, el backend usa `0`. |
| `idioma` | Opcional, hasta 20 caracteres. El dataset actual usa `es`. |
| `pais`, `estado`, `ciudad` | Opcionales, hasta 100 caracteres cada uno. Solo se guardan en la interacción si el usuario tiene consentimiento `si` y se envía `pais`. |
| `dispositivo` | Opcional, hasta 80 caracteres. Valores del CSV: `Android`, `Escritorio`, `iOS`, `Web`. |
| `etiquetas` | Opcional: arreglo de hasta 20 textos, cada uno de hasta 40 caracteres, o texto separado por `|`; ejemplos del dataset: `arte`, `aviso`, `evento`, `humor`, `juegos`, `musica`, `reglas`. |

Los valores de `tipo`, `tema`, `idioma` y `dispositivo` son ejemplos observados en el dataset, no listas cerradas por el validador. En cambio, `canal` sí está validado contra las seis opciones indicadas.

#### Opciones geográficas autorizadas que aparecen en los datos

La siguiente lista se obtuvo de los CSV del proyecto, solo para interacciones asociadas a usuarios con consentimiento `si`; no incluye ubicaciones de usuarios sin consentimiento. Confirma con la API que la ubicación elegida también está cargada en la instancia que estás probando:

- México: Campeche, Campeche; Cancún, Quintana Roo; Chihuahua, Chihuahua; Ciudad de México, CDMX; Guadalajara, Jalisco; León, Guanajuato; Mérida, Yucatán; Monterrey, Nuevo León; Oaxaca, Oaxaca; Puebla, Puebla; Querétaro, Querétaro; Tijuana, Baja California; Veracruz, Veracruz; Villahermosa, Tabasco.
- Argentina: Buenos Aires, Buenos Aires.
- Colombia: Bogotá, Cundinamarca.
- España: Madrid, Comunidad de Madrid.
- Perú: Lima, Lima.

Si pruebas otra ubicación, usa solo un usuario con consentimiento `si`. Para una persona con consentimiento `no`, omite `pais`, `estado` y `ciudad`; la sección 6.3 explica cómo probar que el backend tampoco las guarda aunque lleguen en la petición.

Valida errores sin crear documentos:

- Crea otra petición POST a `http://localhost:4000/api/interacciones`, con el mismo Bearer Token y este body incompleto:

```json
{
  "id_usuario": "U000001",
  "canal": "Telegram"
}
```

Esperado: **400**, porque falta `tipo`.
- Para comprobar canal inválido, crea otra petición POST a `http://localhost:4000/api/interacciones` con este body; esperado **400**:

```json
{
  "id_usuario": "U000001",
  "canal": "CanalInventado",
  "tipo": "mensaje",
  "texto": "Prueba de validación",
  "sentimiento": 0.2
}
```

- Para comprobar sentimiento fuera de rango, crea otra petición POST a la misma URL con este body; esperado **400**:

```json
{
  "id_usuario": "U000001",
  "canal": "Telegram",
  "tipo": "mensaje",
  "texto": "Prueba de validación",
  "sentimiento": 1.5
}
```

### 4.3 Reemplazar una interacción con PUT

**PUT reemplaza todos los campos editables** de esta interacción; por eso el body debe incluir `texto`, `tema`, `sentimiento` y `etiquetas`. `texto` acepta texto o `null`, `tema` debe ser texto, `sentimiento` un número entre `-1` y `1`, y `etiquetas` una lista de textos (usa `[]` si no hay etiquetas). Crea una petición **PUT** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_VALIDO`. Reemplaza ese sufijo por el `_id` exacto que devolvió el POST válido.

Usa el Bearer Token del login, `Content-Type: application/json` y este body completo:

```json
{
  "texto": "Texto actualizado desde Postman; debe verse en el dashboard sin recargar.",
  "tema": "prueba_actualizada",
  "sentimiento": -0.4,
  "etiquetas": ["prueba", "actualizada"]
}
```

Esperado: **200** y el documento actualizado. Compruébalo con **GET** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_MISMO_ID`; sustituye el texto por el mismo `_id` y verifica los nuevos valores.

Si omites cualquiera de los cuatro campos del body PUT, el backend debe responder **400** y no modificar el registro.

### 4.4 Actualización parcial con PATCH

**PATCH cambia solo los campos que envías** y deja los demás como estaban. La ruta sigue disponible para clientes que necesiten actualizaciones parciales. Envía **PATCH** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_VALIDO`, con Bearer Token, `Content-Type: application/json` y este body:

```json
{
  "sentimiento": 0.3
}
```

Esperado: **200**; solo debe cambiar `sentimiento`. Para las evidencias de la rúbrica, usa el PUT completo de la sección 4.3.

### 4.5 Enviar una interacción con usuario inexistente: cuarentena

Antes, confirma con **GET** a `http://localhost:4000/api/usuarios/POSTMAN_NO_EXISTE_20261125` que ese ID no existe (**404**). Luego crea una petición **POST** a `http://localhost:4000/api/interacciones`, con Bearer Token, `Content-Type: application/json` y este body:

```json
{
  "id_usuario": "POSTMAN_NO_EXISTE_20261125",
  "canal": "Discord",
  "tipo": "mensaje",
  "texto": "Prueba controlada: registro con referencia inexistente para verificar cuarentena.",
  "tema": "prueba_cuarentena",
  "sentimiento": -0.5,
  "etiquetas": ["prueba", "cuarentena"]
}
```

Esperado: **202**, `cuarentena: true`. Copia el `_id` de `documento`; el evento debe aparecer en cuarentena y no como interacción válida.

### 4.6 Eliminar y limpiar los documentos de prueba

Toma primero las capturas requeridas; después limpia exclusivamente los documentos creados en esta ejecución. Para cada DELETE, pega el `_id` que devolvió su POST:

1. Envía **DELETE** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_VALIDO`. Sustituye el sufijo completo por el `_id` exacto que copiaste. Con Bearer Token, esperado **200**; un GET posterior a la misma URL debe dar **404**.
2. Envía **DELETE** a `http://localhost:4000/api/cuarentena/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_HUERFANO`. Sustituye el sufijo completo por el `_id` exacto del POST huérfano. Con Bearer Token, esperado **200**; un GET posterior a la misma URL debe dar **404**.
3. No borres IDs del dataset ni documentos que no hayas creado para la prueba.

El endpoint de eliminación de cuarentena existe para esta limpieza/auditoría; úsalo solo sobre el documento de prueba identificado.

### 4.7 Inventario de endpoints actuales

El proyecto tiene 19 rutas HTTP contando los endpoints del servidor:

| Grupo | Rutas |
|---|---|
| Autenticación (3) | `POST http://localhost:4000/api/auth/login`, `GET http://localhost:4000/api/auth/perfil`, `POST http://localhost:4000/api/auth/logout` |
| Usuarios (3) | `GET http://localhost:4000/api/usuarios/kpis`, `GET http://localhost:4000/api/usuarios`, `GET http://localhost:4000/api/usuarios/U000001` |
| Interacciones (6) | `GET http://localhost:4000/api/interacciones`, `GET http://localhost:4000/api/interacciones/I0001825`, `POST http://localhost:4000/api/interacciones`, `PUT http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST`, `PATCH http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST`, `DELETE http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST` |
| Cuarentena (3) | `GET http://localhost:4000/api/cuarentena`, `GET http://localhost:4000/api/cuarentena/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_HUERFANO`, `DELETE http://localhost:4000/api/cuarentena/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_HUERFANO` |
| Métricas (2) | `GET http://localhost:4000/api/metricas/map-config`, `GET http://localhost:4000/api/metricas/dashboard` |
| Servidor (2) | `GET http://localhost:4000/api/health`, `GET http://localhost:4000/api/dashboard/protegido` |

En las rutas con IDs, los IDs de ejemplo solo muestran dónde va el valor. Sustitúyelos por el ID existente o generado en tu propia respuesta.

## 5. Fase 5 — WebSockets en tiempo real

La mutación se inicia desde Postman; el navegador solo observa. No agregues formularios al dashboard para crear, modificar o eliminar interacciones.

1. Inicia sesión en el navegador en `http://localhost:4000/login.html` y deja el dashboard abierto.
2. Confirma en la consola del navegador que Socket.IO informa `Canal de actualización activo: dashboard` (o la vista a la que navegaste). En el servidor debe aparecer un cliente conectado que permanezca conectado.
3. Envía **POST** a `http://localhost:4000/api/interacciones` con el body válido de la sección 4.2. Sin recargar el navegador, debe aparecer el mensaje/aviso y la interacción en el feed; los indicadores y visualizaciones afectados deben resincronizarse.
4. Envía **PUT** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_VALIDO` con el body completo de la sección 4.3. Sustituye el ID. Sin recargar, debe verse el texto actualizado y la notificación de cambio.
5. Envía **DELETE** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_VALIDO`. Sustituye el ID. Sin recargar, la tarjeta debe desaparecer y las métricas/listas afectadas deben actualizarse.
6. Envía **POST** a `http://localhost:4000/api/interacciones` con el body huérfano de la sección 4.5. Debe actualizarse la vista/contador de cuarentena. Luego elimina el documento de prueba con **DELETE** a `http://localhost:4000/api/cuarentena/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST_HUERFANO` y observa la actualización correspondiente.
7. Si la página muestra el preview de `127.0.0.1:8767`, no uses esa pestaña para afirmar que probaste el WebSocket del backend; utiliza el dashboard servido desde `http://localhost:4000`.

Eventos emitidos por el servidor: `interaccion:nueva`, `interaccion:modificada`, `interaccion:eliminada`, `cuarentena:nueva` y `cuarentena:eliminada`. La suscripción del navegador usa `dashboard:subscribe`.

## 6. Fase 6 — Dashboard analítico

### 6.1 Fuente y estructura

1. Envía **GET** a `http://localhost:4000/api/metricas/dashboard` y conserva el status **200** y el JSON como evidencia REST.
2. Verifica que la respuesta contenga `indicadores_matematicos`, `kpis_historicos`, `grafica_canales`, `grafica_sentimiento`, `grafica_estatus` y `mapa_calor`.
3. Compara los valores del JSON con las tarjetas, gráficas y mapa del dashboard desplegado. No uses capturas del preview con datos simulados como prueba de datos cloud.
4. Usa **GET** a `http://localhost:4000/api/usuarios/kpis` y las listas paginadas para verificar que el padrón/listados provienen de consultas a las bases, no de arreglos fijos en el frontend.

### 6.2 Fórmulas a comprobar

- **Tasa de compromiso:** `(Σ mensajes_30d + Σ reacciones_30d + interacciones API de los últimos 30 días) / usuarios_totales`.
- **Retención saludable:** `(usuarios activos / usuarios totales) × 100`.
- **Integridad referencial:** `(interacciones válidas / (interacciones válidas + cuarentena)) × 100`.
- **Polaridad global:** `Σ sentimiento_i / N`, con resultados en `[-1, 1]`.

Tras POST, PUT y DELETE, comprueba los valores afectados y contrástalos con la definición en `ARQUITECTURA.md`. El cambio de sentimiento debe reflejarse en polaridad; una alta/baja de interacción API debe reflejarse en los conteos pertinentes; una interacción huérfana debe aumentar cuarentena y afectar integridad, no las interacciones válidas.

### 6.3 Privacidad geográfica

1. Envía **GET** a `http://localhost:4000/api/usuarios?page=1&limit=5` y copia el `id_usuario` de un usuario cuyo `consentimiento_datos` sea `"no"`.
2. Crea una petición **POST** a `http://localhost:4000/api/interacciones`, pega el JWT en Bearer Token y usa este body. Sustituye solo el ID por el que copiaste:

```json
{
  "id_usuario": "PEGAR_ID_DE_USUARIO_CON_CONSENTIMIENTO_NO",
  "canal": "Discord",
  "tipo": "mensaje",
  "texto": "Prueba de privacidad geográfica desde Postman.",
  "tema": "seguridad_privacidad",
  "sentimiento": 0.2,
  "idioma": "es",
  "pais": "México",
  "estado": "Yucatán",
  "ciudad": "Mérida",
  "dispositivo": "Web",
  "etiquetas": ["reglas", "aviso"]
}
```

3. Esperado: **201**, pero el documento devuelto y persistido no debe incluir el subobjeto `ubicacion`; tampoco debe crear un punto en el mapa.
4. Copia el `_id` de la respuesta. Captura la evidencia con identificadores personales ocultos y elimina después esa interacción con **DELETE** a `http://localhost:4000/api/interacciones/PEGAR_AQUI_EL_ID_DEVUELTO_POR_EL_POST`.

Haz también la prueba válida con consentimiento `si` para demostrar que una ubicación reconocida puede mostrarse. No infieras coordenadas arbitrarias: si el lugar no se reconoce, no debe aparecer un punto inventado.

### 6.4 Responsividad y ausencia de escrituras desde el dashboard

- Revisa las vistas principales en ancho de escritorio y móvil/tablet con las herramientas responsivas del navegador.
- Comprueba visualmente que no hay formularios de alta/modificación/eliminación de interacciones en el dashboard; esas operaciones se realizan desde Postman.
- Confirma la actualización en vivo sin recargar la página.

## 7. Evidencias que debes guardar para la entrega

Para cada prueba registra fecha/hora, entorno (`local` o URL desplegada), método, URL sin token, status HTTP, resultado esperado/obtenido y nombre de captura.

Capturas recomendadas:

1. Login exitoso y acceso al dashboard (sin contraseña/token visibles).
2. Acceso protegido sin sesión rechazado y con sesión aceptado.
3. `GET http://localhost:4000/api/metricas/dashboard` mostrando petición, status y respuesta relevante.
4. POST válido en Postman junto al dashboard actualizado.
5. PUT de modificación junto al dashboard actualizado.
6. DELETE junto a la desaparición/actualización en el dashboard.
7. POST huérfano (`202`) junto a cuarentena actualizada; opcionalmente evidencia de limpieza posterior.
8. Prueba de privacidad con consentimiento `no`, mostrando que la respuesta no incluye ubicación; anonimiza IDs.
9. URL pública funcional, salud del servidor y cuenta docente probada, sin incluir contraseña.

En las capturas tapa `Authorization`, cookies, JWT, contraseñas, tokens de proveedor y el valor de `apiKey` de CARTO.

## 8. Documentación del proyecto

- `ARQUITECTURA.md`: tecnologías, modelo híbrido, privacidad, fórmulas, paginación y funcionamiento de las vistas.
- `GUIA_PRUEBAS_FASES_3_A_6.md`: este procedimiento reproducible y lista de evidencias.
- **PDF final APA 7**: documento de entrega con descripción del sistema, stack final, número/propósito de endpoints, escalabilidad, capturas de la versión desplegada, pruebas Postman-WebSocket, enlace público, datos de acceso requeridos por el docente, conclusiones y referencias.

El PDF debe reflejar resultados comprobados. No afirmes que la conexión cloud, el despliegue o las pruebas pasaron hasta tener respuestas y capturas del entorno real.
