# txt

Un foro de **solo texto**, pseudoanónimo y moderado. Lo hace [421](https://www.421.news) y funciona en **[txt.421.news](https://txt.421.news)**.

Sin imágenes, sin likes, sin seguidores, sin algoritmo. Las publicaciones se ordenan por la última respuesta y ya.

## Cómo es

- **Solo texto.** Sin imágenes, videos ni links clickeables. Saca de raíz el material de abuso y hace que lo importante sea lo que se escribe.
- **Pseudoanónimo.** Se entra con una cuenta de Google, pero nadie la ve: en cada publicación aparecés con un ID distinto. La cuenta existe para poder suspender a quien no respete las normas. No se guarda el correo.
- **Moderado antes de publicar.** Cada mensaje pasa primero por [Jev](https://typesafe.ai) (TypeSafe), que aprueba solo lo claramente limpio; todo lo demás lo decide [Claude](https://www.anthropic.com/claude). Jev nunca rechaza ni suspende por su cuenta. Si Claude tiene dudas, lo mira una persona. Además, cualquiera puede reportar y hay moderadores.
- **Tolerancia cero** con el abuso infantil, el abuso sexual y la violencia explícita: la cuenta se suspende en el acto.
- **Casi sin JavaScript.** Cuatro scripts propios y chicos: uno actualiza las publicaciones en vivo, otro evita el doble envío al publicar y guarda un borrador de lo que estás escribiendo, para que recargar no lo borre, otro cambia entre tema claro y oscuro sin recargar la página, y otro muestra el mensaje citado al pasar por un `>>N`, sin subir y bajar. Sin ellos, el sitio funciona igual.
- **También en texto plano y en Gemini.** Las páginas de lectura, incluido el índice de secciones, Más comentadas (con filtros) y las estadísticas públicas (`/estadisticas` en Gemini, `/estadisticas.txt` o `curl https://txt.421.news/estadisticas`), se pueden leer como `.txt` y con `curl`. Desde la cápsula Gemini también se puede publicar, responder, guardar e ignorar, con un certificado de cliente vinculado a una cuenta (la primera vez da un código para pegar en la web).

Las estadísticas en texto y Gemini no usan gráficos ni tablas diarias: muestran hoy y el resumen de 30, 60, 90 días o desde siempre (`?periodo=60`, por ejemplo). Visitas, publicaciones, respuestas y cuentas nuevas se acumulan; visitantes y usuarios activos se muestran como promedios diarios, no como personas distintas del período. Conservan los avisos de estimación y de días no medidos; nunca incluyen costos ni la separación de tráfico de moderación, incluso con un certificado vinculado a un moderador.

Las normas completas están en [txt.421.news/normas](https://txt.421.news/normas).

## Cómo está hecho

Node 20 · Express 5 · SQLite (`better-sqlite3`) · HTML armado en el servidor · SDK de Anthropic.

| Archivo | Qué hace |
|---|---|
| `src/app.js` | Rutas, sesiones, CSRF, límites, publicación y moderación. Recibe la base, el moderador y el reloj inyectados, así se testea sin red. |
| `src/sombra.js` | Jev: el primer paso del filtro mixto (`crearFiltroMixto`) y la comparación con Claude. |
| `src/moderation.js` | El filtro con Claude: prompt, criterios y veredicto (`approve` / `queue` / `reject`, más los casos graves). |
| `src/normas.js` | Las normas. Las usan la página `/normas`, el filtro y el menú de reportes. |
| `src/views.js` · `src/html.js` | Plantillas HTML con escape automático. |
| `src/format.js` | Texto de un mensaje a HTML: `>cita`, `>>123` y `[spoiler]`. Escapa todo primero. |
| `src/documentos.js` | Las páginas de lectura como documentos neutros, que se escriben en texto plano o en gemtext. |
| `src/gemini.js` | La cápsula Gemini. Para escribir pide un certificado de cliente vinculado a una cuenta; lo que se publica pasa por el mismo filtro y los mismos límites que la web. |
| `src/google.js` | Login con Google (OAuth con PKCE), sin librerías. |
| `public/` | CSS, los cuatro scripts (`vivo.js`, `formularios.js`, `tema.js`, `citas.js`) e íconos. |

## Correrlo en tu máquina

```sh
npm install
cp .env.example .env      # completá lo que haga falta
npm run dev               # http://localhost:3000
npm test
```

Sin credenciales de Google, en desarrollo `/entrar` ofrece un **acceso de prueba** (un nombre cualquiera y una casilla de admin). Sin `ANTHROPIC_API_KEY`, todos los mensajes van a revisión humana: el filtro falla cerrado. `npm run probar-moderacion` corre el filtro real contra casos de prueba (gasta API).

Para tener algo que mirar, `npm run fixture` carga en la base local 66 publicaciones de ejemplo con respuestas, charlas sobre notas de 421 fechadas en los últimos días (alcanzan para ver la paginación). Se puede correr con el server andando y cuantas veces se quiera: cada vez reemplaza lo que cargó antes. `npm run fixture -- --borrar` las saca. Las cuentas son `fixture-01` a `fixture-16` del acceso de prueba.

### Probar la cápsula Gemini

Con Node y `openssl` en PATH:

```sh
npm run dev:gemini
```

Abrí `gemini://127.0.0.1:1965/` en Lagrange u otro cliente Gemini y aceptá el certificado autofirmado **local**. Para guardar, ignorar, publicar o responder, creá una identidad en el cliente y vinculala con el código que te muestra la cápsula: entrá en `http://127.0.0.1:3000/entrar` con un nombre de prueba y pegalo en Mi cuenta → Gemini.

- Solo escucha en `127.0.0.1`; los puertos 3000 y 1965 deben estar libres.
- La primera vez genera el certificado y carga los ejemplos existentes (tres publicaciones quedan archivadas para probar esa vista).
- Conserva la base, el certificado y el secreto de las sesiones en `data/gemini-local/`, fuera de Git y separados de la base habitual. El certificado dura un año; para renovarlo, apagá el comando y borrá solo `cert.pem` y `key.pem` de esa carpeta. El cliente pedirá aceptar el nuevo.
- No carga el `.env` del repo ni usa Google o APIs externas. **La moderación está simulada y aprueba todo:** es para probar formato y navegación, no el filtro real.
- Al cambiar el código, Node reinicia el servidor; recargá la página en el cliente. `Ctrl+C` lo apaga.

Para empezar de cero, apagalo y borrá `data/gemini-local/`: se pierden solo los datos de esta prueba, incluidas las cuentas y vinculaciones.

## Contribuir

Se aceptan pull requests. Antes, leé [CONTRIBUTING.md](CONTRIBUTING.md): ahí está qué cosas no se van a sumar aunque estén bien hechas.

## Licencia

[GNU Affero General Public License v3.0](LICENSE). Podés usar, estudiar, modificar y compartir txt. Si lo modificás y lo ofrecés como servicio en internet, tenés que ofrecerles a tus usuarios el código con tus cambios, bajo la misma licencia.
