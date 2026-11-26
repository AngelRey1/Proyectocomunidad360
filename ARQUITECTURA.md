# COMMUNITY 360: ARQUITECTURA DE DATOS EN LA NUBE Y DASHBOARD ANALÍTICO EN TIEMPO REAL

## 1. DESCRIPCIÓN DEL PROYECTO
Sistema integral de integración, depuración, persistencia y análisis reactivo para una comunidad virtual y presencial multicanal (Discord, Telegram, TikTok, Instagram, Facebook, Twitter/X).

---

## 2. DECISIÓN ARQUITECTÓNICA: ARQUITECTURA HÍBRIDA (SQL + NoSQL)

Para dar respuesta óptima a la naturaleza dispar de los dos orígenes de datos, se adopta un paradigma de **persistencia políglota (híbrido)**:

### 🏛️ Capa Relacional (SQL): Turso Cloud (LibSQL)
* **Entidad principal:** Padrón Maestro de `usuarios` y tabla de `administradores`.
* **Justificación técnica:**
  * Estructura rígida y homogénea.
  * Garantía estricta de **integridad referencial** y claves primarias (`id_usuario`).
  * Soporte transaccional **ACID** para autenticación segura (almacenamiento de contraseñas con hash Bcrypt y validación de tokens JWT).
  * Almacenamiento de contadores consolidados de actividad (`mensajes_30d`, `reacciones_30d`, `sentimiento_promedio`, `estatus`) para consultas analíticas de alto rendimiento sin sobrecargar la capa NoSQL.

### ⚡ Capa No Relacional (NoSQL): DataStax Astra DB (Apache Cassandra Serverless)
* **Entidad principal:** `interacciones_1000` y registros en `cuarentena`.
* **Justificación técnica:**
  * **Alineación con la industria:** Apache Cassandra es la arquitectura real que utiliza Discord para soportar billones de mensajes y eventos de comunidades.
  * **Campos multivaluados nativos:** El campo `etiquetas` (`humor|musica|aviso`) se almacena como un arreglo documental JSON `["humor", "musica", "aviso"]` sin requerir tablas intermedias N:M.
  * **Privacidad por diseño (*Privacy by Design*):** Para usuarios con `consentimiento_datos = "no"`, el subobjeto `ubicacion` se omite por completo del documento JSON, sin persistir columnas residuales en NULL.
  * **Esquema semiestructurado:** Soporta de forma natural la variación de atributos según el tipo de interacción (comentario con texto largo vs. reacción sin texto vs. respuesta a encuesta).

---

## 3. ESPECIFICACIÓN DE PRIVACIDAD Y REGLAS DE NEGOCIO

1. **Consentimiento de Datos Geográficos:**
   * Si `consentimiento_datos == 'no'`:
     * En SQL (`usuarios`): `pais`, `estado`, `ciudad`, `latitud` y `longitud` se anonimizan (`NULL`).
     * En NoSQL (`interacciones`): Se elimina por completo el subobjeto geográfico `{ ciudad, estado, pais }`.
     * En el Dashboard: No se renderiza en mapas ni visualizaciones geográficas.
     * El mapa resuelve ciudades conocidas junto con su país; si falta el país, solo lo infiere cuando la ciudad es inequívoca. Las ubicaciones no reconocidas no se asignan a coordenadas aleatorias.

2. **Aislamiento de Cuarentena (Integridad Lógica):**
   * Cualquier interacción con un `id_usuario` inexistente en el padrón de SQL es interceptada por el script ETL.
   * **Prohibido eliminar silenciosamente:** Se persiste en la colección `cuarentena` con metadatos de auditoría (`motivo_rechazo: "ID_USUARIO_INEXISTENTE"`, timestamp de procesamiento).

3. **Autenticación y Seguridad (Fase 3):**
   * Contraseñas almacenadas como hash `bcrypt`; nunca se guardan en texto plano.
   * Acceso administrativo validado mediante usuario o correo (como identificador alternativo) y contraseña; el usuario y el correo son únicos.
   * En bases existentes, ejecutar `npm run migrate:admin-usernames` para agregar los nombres de usuario derivados de la parte anterior a `@` en el correo.
   * El backend exige `JWT_SECRET` del entorno y firma JWT con expiración e identificador `jti`. El dashboard recibe el token en una cookie `HttpOnly`, `SameSite=Lax` y `Secure` en producción; el login sin cabecera de cliente devuelve un Bearer token para Postman.
   * `POST /api/auth/logout` revoca el `jti` en Turso, por lo que un token copiado deja de ser aceptado. Las rutas `/index.html` y `/dashboard` validan la cookie en el servidor antes de entregar el HTML.
   * Las credenciales y cadenas de conexión se cargan desde variables de entorno. La clave de teselas de CARTO (`CARTO_API_KEY`) se entrega al dashboard solo mediante una ruta autenticada.
   * REST acepta Bearer o cookie de sesión. Socket.IO exige un token válido/revocable y expone una suscripción de solo lectura; las mutaciones siguen restringidas a las rutas REST usadas desde Postman.
   * La clave de teselas de CARTO (`CARTO_API_KEY`) se guarda en `.env` y se entrega al dashboard solo mediante una ruta autenticada. Restringirla al dominio autorizado en CARTO.

---

## 4. ESTRUCTURA DE DIRECTORIOS

```text
community360/
├── ARQUITECTURA.md              # Documentación técnica y justificación
├── package.json                 # Dependencias del proyecto
├── .env.example                 # Plantilla de variables de entorno (Turso + Astra)
├── data/                        # Archivos CSV originales y limpios
│   ├── comunidad_virtual_usuarios.csv
│   └── comunidad_virtual_interacciones_1000.csv
├── scripts/                     # Procesamiento de datos
│   └── etl.js                   # Limpieza, privacidad, cuarentena y carga
├── src/                         # Backend Express + WebSockets
│   ├── db/                      # Conexiones (Turso SQL y Astra NoSQL)
│   ├── middlewares/             # Auth JWT y validaciones
│   ├── utils/                   # Resolución de ubicaciones geográficas conocidas
│   └── routes/                  # Endpoints REST (auth, metricas, interacciones)
└── public/                      # Dashboard Frontend
    ├── index.html               # Vista del Dashboard analítico
    ├── login.html               # Pantalla de autenticación
    ├── css/
    └── js/
```

## 5. ACTUALIZACIÓN DE CONTADORES

Los totales de usuarios, interacciones y cuarentena se consultan desde las bases de datos al cargar el dashboard; no son cifras fijas. Las altas, modificaciones y bajas de interacciones y cuarentena notificadas por WebSockets programan una actualización agrupada de métricas, gráficas y mapa. Las instancias de Chart.js se conservan y reciben nuevos datos para evitar reconstruir y animar las gráficas en cada actualización. Si la lista completa correspondiente está abierta, también se vuelve a cargar para reflejar el cambio. El dashboard vuelve a consultar REST al iniciar, al reconectarse el socket y al regresar a una pestaña que estuvo oculta; no hace sondeos periódicos.

El dashboard conserva feeds resumidos de las 30 interacciones y 20 registros de cuarentena más recientes. Las vistas completas de usuarios, interacciones y cuarentena muestran 25 registros por página y permiten navegar hacia delante y atrás, además de saltar a páginas visibles en controles numerados; el padrón muestra el total filtrado y las listas de Astra usan `hay_mas` junto con los totales consultados por el dashboard, sin hacer conteos costosos por petición. Las rutas de Astra aceptan `page` y `limit` y usan `skip`/`limit`. Al aplicar un filtro de usuarios, la navegación reinicia a la primera página. Los cambios de interacciones y cuarentena actualizan la página actual cuando la vista está abierta; el padrón se vuelve a consultar al abrirlo o refrescarlo.

La tasa de compromiso usa `ER = (mensajes_30d + reacciones_30d + interacciones_API_30d) / usuarios_totales`. El contador API incluye documentos con `fuente_registro: "api"` cuyo timestamp cae en los últimos 30 días. Así las altas y bajas de esos documentos en Astra se reflejan al recalcular el indicador sin una escritura secundaria susceptible a fallar entre las dos bases de datos. El dashboard muestra también una distribución de polaridad de interacciones asociadas a miembros actualmente activos: positivo si el sentimiento es mayor que `0.1`, neutral entre `-0.1` y `0.1` inclusive, y negativo si es menor que `-0.1`. La agregación cruza el estado vigente del padrón en Turso con `id_usuario` de las interacciones en Astra; no incluye conversaciones de usuarios inactivos o sin referencia en el padrón.

Las operaciones `POST`, `PUT` y `PATCH` de interacciones validan tipos, longitudes, etiquetas y sentimiento en el rango `[-1, 1]`; los datos inválidos reciben HTTP `400` antes de consultar o escribir documentos. `PUT` reemplaza los cuatro campos editables (`texto`, `tema`, `sentimiento`, `etiquetas`) y exige que todos estén presentes; `PATCH` modifica solo los campos enviados. Un usuario de padrón inexistente mantiene el flujo intencional de cuarentena con HTTP `202`.

El dashboard usa una identidad visual de observatorio editorial (rosa y violeta, tipografía serif para títulos y tipografía sans-serif legible con numerales tabulares para indicadores), con vistas de padrón, eventos y cuarentena. En el panel principal, la huella por plataforma y el mapa territorial encabezan las visualizaciones; después se muestran el estado de los usuarios y una serie diaria de interacciones de los últimos 30 días. Esta serie cuenta solo eventos con timestamp válido y usa días UTC; a continuación aparecen los tipos y temas más frecuentes de interacción, y la polaridad general y la de miembros activos. El mapa territorial interactivo representa la intensidad de eventos mediante una capa de calor de Leaflet.heat y muestra el conteo por ubicación en etiquetas numéricas; al seleccionar una etiqueta aparece el detalle. Si el plugin no está disponible, conserva marcadores proporcionales con detalle por ubicación.
