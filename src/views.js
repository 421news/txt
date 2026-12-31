import { html, raw, esc } from './html.js';
import { estatico } from './estaticos.js';
import { BOARDS, GRUPOS, LIMITS, boardBySlug } from './config.js';
import { NORMAS } from './normas.js';
import { formatear, extracto, textoPlano } from './format.js';

const formatoFecha = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: process.env.TZ_SITIO || 'America/Argentina/Buenos_Aires',
});
export const fecha = (ms) => formatoFecha.format(new Date(ms));
const formatoFechaLarga = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: process.env.TZ_SITIO || 'America/Argentina/Buenos_Aires',
});
// La fecha de un mensaje: corta a la vista, completa al pasar el mouse ("viernes, 25 de septiembre
// de 2026, 3:17 p. m."; la corta no dice el año entero y se confunde día y mes) y en datetime para
// lectores de pantalla y buscadores.
const hora = (ms) => html`<time datetime="${new Date(ms).toISOString()}" title="${formatoFechaLarga.format(new Date(ms))}">${fecha(ms)}</time>`;

const esMod = (u) => !!u && (u.role === 'mod' || u.role === 'admin');

const AVISOS = {
  cola: 'Tu mensaje quedó en revisión. Mientras tanto solo lo ves vos.',
  reportado: 'Gracias por el reporte. Lo va a revisar un moderador.',
  ignorado: 'Listo. Lo ignorado se ve colapsado y al final; lo podés desplegar o dejar de ignorar cuando quieras.',
  'cuenta-borrada': 'Tu cuenta y tus mensajes quedaron borrados.',
  'mensaje-borrado': 'Tu mensaje quedó borrado.',
  'publicacion-borrada': 'Tu publicación quedó borrada.',
  'gemini-ok': 'Listo: ya podés escribir desde Gemini con ese certificado.',
  'gemini-invalido': 'El código no existe o venció (dura 15 minutos). Pedí uno nuevo desde Gemini.',
  'gemini-suspendida': 'Mientras dure la suspensión no se pueden vincular certificados.',
  'gemini-tope': 'Llegaste al máximo de 5 certificados. Desvinculá alguno antes de sumar otro.',
};

const AYUDA = raw(
  '<code>&gt;</code> al inicio de una línea: cita · <code>&gt;&gt;123</code>: referencia a un post · <code>[spoiler]texto[/spoiler]</code> · <a href="/formato">Todos los códigos</a>',
);

// Botón de tema: se dibujan los dos y el CSS muestra el que corresponde al tema que se está viendo
// (también cuando sigue al sistema, que el servidor no conoce).
// Íconos en SVG inline: toman el color del texto (currentColor), así sirven en los dos temas.
const svg = (cuerpo) => raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${cuerpo}</svg>`);
const ICONOS = {
  sol: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>'),
  luna: svg('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  correo: svg('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 7l9 6 9-6"/>'),
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  persona: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'),
  catalogo: svg('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>'),
  lista: svg('<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>'),
  lupa: svg('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
  escudo: svg('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M12 8v4M12 16h.01"/>'),
  marcador: svg('<path d="M6 3h12v18l-6-4.5L6 21z"/>'),
  marcadorLleno: svg('<path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor"/>'),
  contraste: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>'),
};

// Tema: un desplegable (<details>, sin JavaScript) con todos los temas y "sistema" (2026-10-24, pedido del
// usuario; antes era un botón sol/luna que solo pasaba de claro a oscuro). Cada opción es un link a /tema.
const NOMBRES_TEMA = { auto: 'Sistema', claro: 'Claro', oscuro: 'Oscuro', descanso: 'Descanso', monocromo: 'Monocromo' };
function botonTema(ruta, tema) {
  const volver = encodeURIComponent(ruta);
  const opciones = ['auto', ...Object.keys(COLOR_TEMA)];
  return html`<details class="boton-tema menu-cab"><summary class="icono" title="Tema" aria-label="Tema">${ICONOS.contraste}</summary>
  <div class="menu-desplegable temas-menu">${opciones.map((v) => html`<a href="/tema?t=${v}&amp;volver=${volver}" rel="nofollow"${(tema ?? 'auto') === v ? raw(' aria-current="true"') : ''}><span class="muestra muestra-${v}" aria-hidden="true">Aa</span> ${NOMBRES_TEMA[v]}</a>`)}</div>
</details>`;
}

// HORDA (2026-10-31): el juego de 421, en los menús (≡ Menú de escritorio y Secciones del celular).
const linkHorda = (ctx) => (ctx.horda ? html`<a href="/horda" title="El juego de 421">HORDA</a>` : '');

// Barra de secciones de escritorio: sólo las 4 categorías principales y el índice (2026-10-31, pedido del
// usuario; desde el 2026-10-24 iba a lo 4chan, [MADRE / cod / cod], con txt aparte). Las subsecciones y txt
// siguen en el índice, en el menú del celular y al publicar. Estando en una subsección se marca su categoría.
// Termina abierta: el que la llama cierra el <nav>.
function barraSecciones(ruta, horda) {
  const actual = boardBySlug(ruta.split('?')[0].match(/^\/b\/([^/]+)/)?.[1]);
  const link = (b) => {
    const activa = actual?.grupo === b.slug, exacta = actual?.slug === b.slug;
    return html`<a href="/b/${b.slug}" class="madre${activa ? ' activa' : ''}"${exacta ? raw(' aria-current="page"') : ''}>${b.nombre}</a>`;
  };
  return html`<nav class="secciones" aria-label="Secciones">${GRUPOS.filter(({ madre }) => madre.slug !== 'txt').map(({ madre }) => html`<span class="grupo">[${link(madre)}]</span>`)}<span class="grupo">[<a href="/secciones" title="Todas las secciones"${ruta.split('?')[0] === '/secciones' ? raw(' class="activa" aria-current="page"') : ''}>índice</a>]</span><span class="grupo">[${linkFuera('/top', 'más comentadas', ruta)}]</span>${horda ? html`<span class="grupo">[${linkFuera('/horda', 'horda', ruta)}]</span>` : ''}`;
}
// Lo del foro que no es una sección (2026-10-31, opción C del usuario: antes estaba en el menú de arriba). Entre
// corchetes y en minúscula, como el índice: las mayúsculas quedan para las secciones.
const linkFuera = (href, texto, ruta) => html`<a href="${href}"${ruta.split('?')[0] === href ? raw(' class="activa" aria-current="page"') : ''}>${texto}</a>`;

// Menú de la cuenta, el mismo en escritorio (botón Cuenta de arriba) y en el celular (Cuenta, abajo): sólo lo
// personal, cada opción una pestaña de Mi cuenta (2026-10-31, opción C del usuario). Normas y Formato quedaron en
// el pie (y Formato al lado de publicar); Respuestas tiene su ícono; Más comentadas y HORDA, la barra de secciones.
function menuCuenta(ctx) {
  return html`${PESTAÑAS_CUENTA.map(([href, nombre]) => html`<a href="${href}">${nombre}</a>`)}
      ${esMod(ctx.user) ? html`<a href="/mod">Moderación${ctx.pendientesMod ? ` (${ctx.pendientesMod})` : ''}</a><a href="/mod/estadisticas">Estadísticas y costos</a>` : ''}
      <form method="post" action="/salir"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button class="enlace">Salir</button></form>`;
}
const PESTAÑAS_CUENTA = [['/mios', 'Mis posteos'], ['/guardados', 'Guardados'], ['/ignorados', 'Ignorados'], ['/cuenta', 'Ajustes']];
// Encabezado común de las páginas de la cuenta: "Mi cuenta" y las cuatro pestañas.
function cabeceraCuenta(actual) {
  return html`<h1>Mi cuenta</h1>
<nav class="filtros-top pestanas-cuenta" aria-label="Mi cuenta"><p>${PESTAÑAS_CUENTA.map(([href, nombre]) => html`<a href="${href}"${href === actual ? raw(' aria-current="true"') : ''}>${nombre.replace('Mis posteos', 'Posteos')}</a>`)}</p></nav>`;
}

// Barra inferior para celular (en escritorio se oculta por CSS y queda la barra de arriba).
function barraAbajo(ctx) {
  const { user, csrf, ruta = '/', novedades } = ctx;
  const camino = ruta.split('?')[0];
  const seccion = camino.match(/^\/b\/([^/]+)/)?.[1];
  const publicar = user ? `${seccion ? `/b/${seccion}` : '/'}?publicar=1#publicar` : '/entrar';
  const activa = (cond) => (cond ? raw(' class="activa"') : '');
  return html`<nav class="abajo" aria-label="Navegación">
  <a href="/"${activa(camino === '/')}><b>⌂</b>Inicio</a>
  <details class="abajo-menu"><summary${activa(!!seccion)}><b>☰</b>Secciones</summary>
    <div class="menu-abajo">${GRUPOS.map(({ madre, hijas }) => html`<a class="madre" href="/b/${madre.slug}">${madre.nombre}</a>${hijas.map((b) => html`<a class="hija" href="/b/${b.slug}">${b.nombre}</a>`)}`)}<a class="todas" href="/secciones">Todas las secciones</a><a href="/top">Más comentadas</a>${linkHorda(ctx)}</div>
  </details>
  <a href="${publicar}"><b>+</b>Publicar</a>
  ${user
    ? html`<a href="/respuestas"${activa(camino === '/respuestas')}><b>✉${novedades ? html`<span class="badge">${novedades}</span>` : ''}</b>Respuestas</a>
  <details class="abajo-menu derecha"><summary${activa([...PESTAÑAS_CUENTA.map(([h]) => h), '/mod'].includes(camino))}><b>☺${ctx.pendientesMod ? html`<span class="badge" title="Para moderar">${ctx.pendientesMod}</span>` : ''}</b>Cuenta</summary>
    <div class="menu-abajo">${menuCuenta(ctx)}</div>
  </details>`
    : html`<a href="/entrar"${activa(camino === '/entrar')}><b>→</b>Entrar</a>
  <a href="/normas"${activa(camino === '/normas')}><b>§</b>Normas</a>`}
</nav>`;
}

// Misma regla que documentos.rutaTxt (no se importa para no crear un ciclo views ↔ documentos).
const versionTexto = (ruta) => {
  const [camino, query] = ruta.split('?');
  return `${camino === '/' ? '/index' : camino}.txt${query ? `?${query}` : ''}`;
};

// Fondo de cada tema, para la barra del navegador en el celular. Tiene que coincidir con --fondo.
const COLOR_TEMA = { oscuro: '#020803', claro: '#f5eddc', descanso: '#191a1d', monocromo: '#161616' };

export const DESCRIPCION_SITIO =
  'Foro de texto de 421. Tecnología, cultura, música, juegos y vida real.';

// SEO: cada página lleva descripción, canonical y Open Graph. `indexar: false` para lo que no
// tiene que aparecer en buscadores (entrar, cuenta, moderación, vistas duplicadas, errores).
// `canonical` es la ruta sin dominio; si falta, no se emite. `jsonLd` es un objeto que va tal cual.
// Zócalo con las últimas notas de 421 (2026-10-31), arriba de todo y fuera de la barra fija: corre de costado
// solo con CSS (se frena al pasar el mouse o con el foco, y queda quieto con "reducir movimiento", que deja
// desplazarlo a mano). La lista va dos veces para que el giro no tenga corte; la copia no la leen ni el
// lector de pantalla ni el tabulador.
function zocalo421(notas) {
  if (!notas?.length) return '';
  const lista = (copia) =>
    html`<ul class="zocalo-lista"${copia ? raw(' aria-hidden="true"') : ''}>${notas.map(
      (n) => html`<li><a href="${n.url}"${copia ? raw(' tabindex="-1"') : ''}>${n.titulo}</a></li>`,
    )}</ul>`;
  return html`<nav class="zocalo" aria-label="Últimas notas de 421"><a class="zocalo-marca" href="https://www.421.news/es/?utm_source=txt&amp;utm_medium=zocalo">421</a><div class="zocalo-pista"><div class="zocalo-cinta">${lista(false)}${lista(true)}</div></div></nav>
`;
}

export function pagina(ctx, { titulo, cuerpo, aviso, descripcion = DESCRIPCION_SITIO, canonical, indexar = true, tipo = 'website', jsonLd }) {
  const { user, csrf, siteName, baseUrl, tema, ruta = '/' } = ctx;
  const tituloCompleto = titulo ? `${titulo} · ${siteName}` : `${siteName} · foro de texto de 421`;
  const tituloPestana = ctx.novedades ? `(${ctx.novedades}) ${tituloCompleto}` : tituloCompleto;
  const url = canonical ? `${baseUrl}${canonical}` : null;
  // Un "</" dentro del JSON cerraría el <script>: se escapa.
  const ld = jsonLd ? raw(`<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`) : '';
  return `<!doctype html>${html`<html lang="es"${tema ? raw(` data-tema="${tema}"`) : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${tituloPestana}</title>
<meta name="description" content="${descripcion}">
${indexar ? '' : raw('<meta name="robots" content="noindex, follow">')}
${url ? html`<link rel="canonical" href="${url}">` : ''}
${canonical && /^\/($|b\/|h\/|normas$|texto$)/.test(canonical) ? html`<link rel="alternate" type="text/plain" href="${baseUrl}${versionTexto(canonical)}">` : ''}
<meta property="og:site_name" content="${siteName}">
<meta property="og:locale" content="es_AR">
<meta property="og:type" content="${tipo}">
<meta property="og:title" content="${tituloCompleto}">
<meta property="og:description" content="${descripcion}">
${url ? html`<meta property="og:url" content="${url}">` : ''}
<meta property="og:image" content="${baseUrl}${estatico('og.jpg')}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="&gt;_ txt · solo texto. Foro pseudoanónimo de 421">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${baseUrl}${estatico('og.jpg')}">
<meta name="twitter:site" content="@421net">
<meta name="twitter:title" content="${tituloCompleto}">
<meta name="twitter:description" content="${descripcion}">
${ld}
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/static/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png">
${tema
  ? html`<meta name="theme-color" content="${COLOR_TEMA[tema]}">`
  : raw('<meta name="theme-color" content="#020803" media="(prefers-color-scheme: dark)">\n<meta name="theme-color" content="#f5eddc" media="(prefers-color-scheme: light)">')}
<link rel="stylesheet" href="${estatico('style.css')}">
<script src="${estatico('tema.js')}" data-colores="${JSON.stringify(COLOR_TEMA)}" defer></script>
${user ? html`<script src="${estatico('formularios.js')}" defer></script>` : ''}
</head>
<body>
${zocalo421(ctx.notas421)}<header class="cabecera">
  <div class="cab-fila">
    <a class="marca" href="/">${siteName}</a>
    <div class="cab-der">
      <a class="icono lupa" href="/buscar" title="Buscar" aria-label="Buscar">${ICONOS.lupa}</a>
      ${esListado(ruta) ? selectorVista(ctx.vista, ruta) : ''}
      ${botonTema(ruta, tema)}
      ${ctx.pendientesMod
        ? html`<a class="icono mod-pendientes" href="/mod" title="Moderación: ${ctx.pendientesMod} para revisar" aria-label="Moderación (${ctx.pendientesMod} para revisar)">${ICONOS.escudo}<span class="badge">${ctx.pendientesMod}</span></a>`
        : ''}
      ${user
        ? html`<a class="icono correo${ctx.novedades ? ' hay-novedades' : ''}" href="/respuestas" title="Respuestas" aria-label="Respuestas${ctx.novedades ? ` (${ctx.novedades} nuevas)` : ''}">${ICONOS.correo}${ctx.novedades ? html`<span class="badge">${ctx.novedades}</span>` : ''}</a>`
        : html`<a class="icono" href="/entrar">Entrar</a>`}
      ${user
        ? html`<details class="menu-cab">
        <summary class="icono" aria-label="Cuenta">${ICONOS.persona}<span>Cuenta</span></summary>
        <div class="menu-desplegable">${menuCuenta(ctx)}</div>
      </details>`
        : ''}
    </div>
  </div>
  ${barraSecciones(ruta, ctx.horda)}</nav>
</header>
<main>
${aviso && Object.hasOwn(AVISOS, aviso) ? html`<p class="aviso">${AVISOS[aviso]}</p>` : ''}
${cuerpo}
</main>
${barraAbajo(ctx)}
<footer class="pie"><a href="/secciones">Secciones</a> · <a href="/normas">Normas</a> · <a href="/formato">Formato</a> · <a href="/texto">Versión texto</a> · <a href="/estadisticas">Estadísticas</a> · <a href="/terminos">Términos</a> · <a href="/privacidad">Privacidad</a>${ctx.codigoUrl ? html` · <a href="${ctx.codigoUrl}">Código fuente</a> (AGPLv3)` : ''}</footer>
<link rel="stylesheet" href="/visto.css">
</body>
</html>`}`;
}

export const mensaje = (titulo, texto) => html`<h1>${titulo}</h1><p>${texto}</p>`;

// Un hilo en un listado: mensaje inicial, "N respuestas omitidas" y las últimas respuestas.
function listaHilos(ctx, hilos, { conTablon = false } = {}) {
  if (!hilos.length) return html`<p class="ayuda">No hay publicaciones todavía.</p>`;
  const ignoradas = hilos.filter((t) => t.ignorado);
  return hilos.map((t) => {
    const titulo = html`<h2><a href="/h/${t.id}">${t.subject}</a>${marcaFijada(t)}${marcaNovedad(t)}${conTablon
      ? html` <a class="etiqueta" href="/b/${t.board}">${boardBySlug(t.board)?.nombre}</a>`
      : ''}${t.ignorado ? marcaIgnorada(t) : ''}</h2>`;
    const resto = html`${vistaPost(ctx, t.op, { esOp: true, resumen: true })}
  ${t.omitidas
    ? html`<p class="omitidas">${t.omitidas === 1 ? '1 respuesta omitida' : `${t.omitidas} respuestas omitidas`}. <a href="/h/${t.id}">Ver la publicación completa</a></p>`
    : ''}
  ${t.respuestas.map((p) => vistaPost(ctx, p, { resumen: true }))}
  <p class="ayuda pie-resumen"><span><a href="/h/${t.id}#responder">Responder</a> · ${t.reply_count} respuestas${t.locked ? ' · cerrada' : ''}</span>${accionesListado(ctx, t)}</p>`;
    const separador = t === ignoradas[0] ? separadorIgnorados(ignoradas.length, PUBLICACIONES_IGNORADAS) : '';
    if (t.ignorado) {
      return html`${separador}<section class="hilo-resumen ignorado"><details><summary>${titulo}</summary>${resto}</details></section>`;
    }
    return html`<section class="hilo-resumen${t.fijado ? ' fijada' : ''}">${titulo}${resto}</section>`;
  });
}

const PUBLICACIONES_IGNORADAS = { singular: 'publicación ignorada', plural: 'publicaciones ignoradas' };
// En el título de una publicación ignorada (colapsada): la marca y cómo dejar de ignorarla.
const marcaIgnorada = (t) =>
  html` <span class="marca-ignorado">ignorada</span> <a class="dejar-de-ignorar" href="/p/${t.op_post_id}/ignorar" rel="nofollow">Dejar de ignorar</a>`;

// "nuevo" si se abrió desde tu visita anterior, o "N nuevas" si tiene respuestas desde entonces.
function marcaNovedad(t) {
  if (t.esNuevo) return html` <span class="marca-nuevo">nuevo</span>`;
  if (t.nuevas) return html` <span class="marca-nuevo">${t.nuevas === 1 ? '1 nueva' : `${t.nuevas} nuevas`}</span>`;
  return '';
}

// Guardar (marcador) e ignorar la publicación desde un listado, sin entrar (2026-10-24, pedido del usuario).
// Sin JavaScript: cada botón es un formulario que vuelve a la misma página. La propia no se ignora.
function accionesListado(ctx, t) {
  if (!ctx.user) return '';
  const form = (accion, quitar, contenido, titulo) =>
    html`<form class="accion" method="post" action="/h/${t.id}/${accion}"><input type="hidden" name="_csrf" value="${ctx.csrf}"><input type="hidden" name="volver" value="${ctx.ruta ?? '/'}">${quitar ? raw('<input type="hidden" name="quitar" value="1">') : ''}<button class="enlace" title="${titulo}" aria-label="${titulo}">${contenido}</button></form>`;
  const ignorar = t.op_user_id === ctx.user.id || t.ignorado ? '' : form('ignorar', false, 'ignorar', 'Ignorar esta publicación');
  const guardar = t.guardado
    ? form('guardar', true, ICONOS.marcadorLleno, 'Guardada: tocá para sacarla de guardados')
    : form('guardar', false, ICONOS.marcador, 'Guardar');
  return html`<span class="acciones-listado">${ignorar}${guardar}</span>`;
}

// Catálogo: una ficha por hilo (asunto, comienzo del mensaje, respuestas).
function catalogo(ctx, hilos, { conTablon = false } = {}) {
  if (!hilos.length) return html`<p class="ayuda">No hay publicaciones todavía.</p>`;
  const ignoradas = hilos.filter((t) => t.ignorado);
  return html`<div class="catalogo">${hilos.map((t) => {
    const barra = html`<div class="ficha-barra"><span>${conTablon ? boardBySlug(t.board)?.nombre : `No.${t.op_post_id}`}</span><span class="solo-eww"> · </span><span>${marcaFijada(t)}${marcaNovedad(t)} R: ${t.reply_count}</span></div>`;
    const titulo = html`<h2 class="ficha-titulo"><a class="ficha-asunto" href="/h/${t.id}"><strong>${t.subject}</strong></a>${t.ignorado ? marcaIgnorada(t) : ''}</h2>`;
    const resto = html`<div class="ficha-texto">${extracto(textoPlano(t.op_body), 180)}</div>
    <div class="ficha-pie"><span class="ficha-fecha">${fecha(t.bumped_at)}${t.locked ? ' · cerrada' : ''}</span>${accionesListado(ctx, t)}</div>`;
    if (t.ignorado) {
      return html`${t === ignoradas[0] ? separadorIgnorados(ignoradas.length, PUBLICACIONES_IGNORADAS) : ''}<article class="ficha ignorado"><details><summary>${titulo}</summary>${barra}${resto}</details></article>`;
    }
    return html`<article class="ficha${t.fijado ? ' fijada' : ''}">${barra}${titulo}${resto}</article>`;
  })}</div>`;
}

// Los links pasan por /vista, que guarda la elección en una cookie y vuelve acá. El `volver` va sin
// query: cada vista trae distinta cantidad de hilos por página, así que la página N no es la misma.
// Catálogo o lista: arriba, con los demás botones, sólo donde hay un listado de publicaciones (portada, secciones
// y sus archivos). Hasta el 2026-10-31 iba debajo de Publicar; ese día salieron de arriba Más comentadas y
// Estadísticas (son páginas, no acciones: están en la barra de secciones y en el pie).
const esListado = (ruta = '/') => /^\/(b\/[a-z-]+(\/archivo)?)?$/.test(ruta.split('?')[0]);
function selectorVista(vista, ruta = '/') {
  const volver = encodeURIComponent(ruta.split('?')[0]);
  const opcion = (v, nombre) =>
    html`<a class="icono" href="/vista?v=${v}&amp;volver=${volver}" rel="nofollow" title="Vista de ${nombre}"${vista === v ? raw(' aria-current="true"') : ''}>${ICONOS[v]}<span class="solo-lector">Vista de ${nombre}</span></a>`;
  return html`<nav class="vistas" aria-label="Vista de las publicaciones">${opcion('catalogo', 'catálogo')}${opcion('lista', 'lista')}</nav>`;
}

const listado = (ctx, hilos, vista, opciones) =>
  vista === 'lista' ? listaHilos(ctx, hilos, opciones) : catalogo(ctx, hilos, opciones);

function paginacion(paginaActual, totalPaginas, parametros = {}) {
  if (totalPaginas <= 1) return '';

  const url = (pagina) => `?${new URLSearchParams({ ...parametros, pagina })}`;

  function renderPagina(pagina) {
    if (pagina === paginaActual) {
      return html`<strong aria-current="page" aria-label="Página ${pagina}">${pagina}</strong>`;
    }
    return html`<a href="${url(pagina)}" aria-label="Página ${pagina}">${pagina}</a>`;
  }

  const paginasVisibles = [];

  if (totalPaginas <= 7) {
    for (let pagina = 1; pagina <= totalPaginas; pagina++) paginasVisibles.push(pagina);
  } else {
    let primeraPaginaVisible = paginaActual - 1;

    if (primeraPaginaVisible < 2) primeraPaginaVisible = 2;
    if (primeraPaginaVisible > totalPaginas - 3) primeraPaginaVisible = totalPaginas - 3;
    const ultimaPaginaVisible = primeraPaginaVisible + 2;

    paginasVisibles.push(1);

    for (let pagina = primeraPaginaVisible; pagina <= ultimaPaginaVisible; pagina++) {
      paginasVisibles.push(pagina);
    }

    paginasVisibles.push(totalPaginas);
  }

  const elementosPaginacion = [];
  let ultimaPaginaAgregada = 0;

  for (const pagina of paginasVisibles) {
    const paginasOmitidas = pagina - ultimaPaginaAgregada - 1;
    if (paginasOmitidas === 1) {
      elementosPaginacion.push(renderPagina(pagina - 1));
    } else if (paginasOmitidas > 1) {
      elementosPaginacion.push(html`<span aria-hidden="true">…</span>`);
    }
    elementosPaginacion.push(renderPagina(pagina));
    ultimaPaginaAgregada = pagina;
  }

  return html`<nav class="paginas" aria-label="Paginación">
${paginaActual > 1 ? html`<a href="${url(paginaActual - 1)}" rel="prev">← Anterior</a>` : ''}
${elementosPaginacion}
${paginaActual < totalPaginas ? html`<a href="${url(paginaActual + 1)}" rel="next">Siguiente →</a>` : ''}
</nav>`;
}

// La portada son los hilos de todos los tablones, ordenados por última respuesta.
export function portada(ctx, { hilos, vista, pagina: actual, paginas, form, masComentadas }) {
  return html`<h1 class="solo-lector">Últimas publicaciones</h1>
${formHilo(ctx, null, form)}
<div class="portada-con-top">
<div class="portada-listado">${listado(ctx, hilos, vista, { conTablon: true })}</div>
${actual === 1 && masComentadas ? bloqueMasComentadas(masComentadas) : ''}
</div>
${paginacion(actual, paginas, vista === 'lista' ? { vista } : {})}`;
}

const estadoHilo = (t) => (t.archived ? 'archivada' : t.locked ? 'cerrada' : 'abierta');

// Bloque de la portada: las más comentadas, abiertas o archivadas. El cambio es instantáneo y sin
// JavaScript: dos radios y el CSS muestra la lista del que está marcado (sin CSS se ven las dos).
function bloqueMasComentadas({ abiertas, archivadas }) {
  if (!abiertas.length && !archivadas.length) return '';
  const lista = (clase, hilos, estado) => html`<ol class="top-lista ${clase}">${hilos.length
    ? hilos.map((t) => html`<li${t.ignorado ? raw(' class="ignorado"') : ''}><a href="/h/${t.id}">${t.subject}</a> <span class="top-n">${t.reply_count}${t.locked && !t.archived ? ' · cerrada' : ''}</span></li>`)
    : html`<li class="ayuda">Todavía no hay publicaciones ${estado}.</li>`}</ol>`;
  return html`<aside class="ficha mas-comentadas" aria-labelledby="titulo-top">
  <div class="ficha-barra"><h2 id="titulo-top">Más comentadas</h2><a href="/top">ver todas</a></div>
  <input type="radio" name="top-estado" id="top-abiertas" checked><input type="radio" name="top-estado" id="top-archivadas">
  <div class="top-filtro" role="group" aria-label="Estado"><label for="top-abiertas">Abiertas</label><label for="top-archivadas">Archivadas</label></div>
  ${lista('de-abiertas', abiertas, 'abiertas')}
  ${lista('de-archivadas', archivadas, 'archivadas')}
</aside>`;
}

// Índice de secciones (/secciones), como la home de 4chan: las cuatro madre con las que cuelgan, y txt aparte.
export function secciones(ctx, { cantidades }) {
  const item = (b) => html`<li><a href="/b/${b.slug}">${b.nombre}</a> <span class="cod">/${b.codigo}/</span> <span class="n">· ${(cantidades[b.slug] ?? 0).toLocaleString('es-AR')}</span><span class="desc">${b.descripcion}</span></li>`;
  return html`<header class="tablon-cabecera">
  <h1>Secciones</h1>
  <p>Pseudoanónimo y moderado: cada mensaje se revisa antes de publicarse. <a href="/normas">Normas</a></p>
</header>
<div class="indice-secciones">${GRUPOS.map(({ madre, hijas }) => html`<section class="cat"><h2>${madre.slug === 'txt' ? 'El foro' : madre.nombre}</h2><ul>${[madre, ...hijas].map(item)}</ul></section>`)}
<section class="cat"><h2>Además</h2><ul><li><a href="/top">Más comentadas</a> <span class="cod">/top</span><span class="desc">Las ${LIMITS.topPorPagina} publicaciones con más respuestas.</span></li></ul></section>
</div>`;
}

const PERIODOS_TOP = [['siempre', 'Siempre'], ['anio', 'Último año'], ['mes', 'Último mes'], ['semana', 'Última semana']];
const ESTADOS_TOP = [['todas', 'Todas'], ['abiertas', 'Abiertas'], ['archivadas', 'Archivadas']];

// Página /top: las 25 con más respuestas de cada filtro, sin páginas. Filtros como links (sin formulario ni JavaScript).
// Peso neto (issue #38): un millón de caracteres = un kilo. Con una decimal mientras sea menos de 10.
export const kilosTexto = (k) => {
  const n = k < 10 ? Math.round(k * 10) / 10 : Math.round(k);
  return `${n.toLocaleString('es-AR')} ${n === 1 ? 'kilo' : 'kilos'}`;
};

export function top(ctx, { hilos, filtros, kilos = null }) {
  const url = (cambio) => {
    const f = { ...filtros, ...cambio };
    const p = new URLSearchParams();
    if (f.periodo !== 'siempre') p.set('periodo', f.periodo);
    if (f.estado !== 'todas') p.set('estado', f.estado);
    if (f.seccion) p.set('seccion', f.seccion);
    return `/top${p.size ? `?${p}` : ''}`;
  };
  const opcion = (cambio, nombre, activa) =>
    html`<a href="${url(cambio)}"${activa ? raw(' aria-current="true"') : ''}>${nombre}</a>`;
  const ignoradas = hilos.filter((t) => t.ignorado);
  return html`<header class="tablon-cabecera">
  <h1>Más comentadas</h1>
  <p>Las ${LIMITS.topPorPagina} publicaciones con más respuestas, abiertas y archivadas.</p>
  ${kilos === null ? '' : html`<p class="peso-neto"><strong>${kilosTexto(kilos)}</strong> <span class="ayuda">de peso neto acumulado: todo lo publicado en txt, a un kilo por millón de caracteres.</span></p>`}
</header>
<nav class="filtros-top" aria-label="Filtros">
  <p><span class="ayuda">Estado:</span> ${ESTADOS_TOP.map(([v, n]) => opcion({ estado: v }, n, filtros.estado === v))}</p>
  <p><span class="ayuda">Período:</span> ${PERIODOS_TOP.map(([v, n]) => opcion({ periodo: v }, n, filtros.periodo === v))}</p>
  <p><span class="ayuda">Sección:</span> ${opcion({ seccion: '' }, 'Todas', !filtros.seccion)} ${BOARDS.map((b) => opcion({ seccion: b.slug }, b.nombre, filtros.seccion === b.slug))}</p>
</nav>
${hilos.length
  ? html`<ol class="ranking">${hilos.map((t) => html`${t === ignoradas[0] ? html`<li class="separador">${separadorIgnorados(ignoradas.length, PUBLICACIONES_IGNORADAS)}</li>` : ''}<li${t.ignorado ? raw(' class="ignorado"') : ''}>
  <a class="ranking-asunto" href="/h/${t.id}">${t.subject}</a> <span class="ranking-r">R: ${t.reply_count}</span>
  <span class="ranking-meta">${boardBySlug(t.board)?.nombre} · ${fecha(t.created_at)} <span class="estado-hilo ${estadoHilo(t)}">${estadoHilo(t)}</span>${t.ignorado ? html` <span class="marca-ignorado">ignorada</span>` : ''}</span>
</li>`)}</ol>`
  : html`<p class="ayuda">No hay publicaciones con respuestas para estos filtros.</p>`}`;
}

function bloqueoPublicar(ctx, accion) {
  if (!ctx.user) return html`<p class="invitacion"><a href="/entrar">Entrá</a> para ${accion}.</p>`;
  if (ctx.user.banned_until && ctx.user.banned_until > ctx.ahora) {
    return html`<p class="aviso">Tu cuenta está suspendida hasta el ${fecha(ctx.user.banned_until)}. Motivo: ${ctx.user.ban_reason}</p>`;
  }
  return null;
}

// Sin board (portada), el formulario pide elegir el tablón.
// Vista previa: el mensaje formateado con el mismo formatear() que usa el sitio, sin publicarlo ni
// pasarlo por el filtro (no gasta API). Va arriba del formulario, que conserva el texto.
function vistaPrevia(asunto, cuerpo, ids = new Set()) {
  if (!cuerpo) return '';
  return html`<section class="vista-previa" aria-label="Vista previa">
  <p class="ayuda">Vista previa: todavía no se publicó.</p>
  ${asunto ? html`<h2>${asunto}</h2>` : ''}
  <div class="texto">${raw(formatear(cuerpo, { idsLocales: ids }))}</div>
</section>`;
}

function formHilo(ctx, board, { asunto = '', cuerpo = '', tablon = '', error, abrir, previa } = {}) {
  const bloqueo = bloqueoPublicar(ctx, 'publicar');
  if (bloqueo) return bloqueo;
  return html`<details class="nuevo-hilo" id="publicar"${error || asunto || cuerpo || abrir ? raw(' open') : ''}>
  <summary>Publicar${board ? ` en ${board.nombre}` : ''}</summary>
  ${previa ? vistaPrevia(asunto, cuerpo) : ''}
  <form class="form-post" method="post" autocomplete="off" action="${board ? `/b/${board.slug}/hilo` : '/hilo'}">
    ${error ? html`<p class="error">${error}</p>` : ''}
    <input type="hidden" name="_csrf" value="${ctx.csrf}">
    ${board
      ? ''
      : html`<label>Tablón <select name="tablon" required>
      <option value="">Elegí dónde publicarlo</option>
      ${GRUPOS.map(({ madre, hijas }) => html`<optgroup label="${madre.nombre}">${[madre, ...hijas].map((b) => html`<option value="${b.slug}"${b.slug === tablon ? raw(' selected') : ''}>${b.nombre}</option>`)}</optgroup>`)}
    </select></label>`}
    <label>Asunto <input type="text" name="asunto" maxlength="${LIMITS.asunto}" required value="${asunto}"></label>
    <label>Mensaje <textarea name="cuerpo" rows="8" maxlength="${LIMITS.cuerpo}" required>${cuerpo}</textarea></label>
    <p class="botones"><button>Publicar</button> <button class="secundario" name="vista" value="1" formnovalidate>Vista previa</button> <a class="boton secundario cancelar" href="${board ? `/b/${board.slug}` : '/'}">Cancelar</a></p>
    <p class="ayuda">${AYUDA}</p>
  </form>
</details>`;
}

function formRespuesta(ctx, thread, { cuerpo = '', sage = false, error, previa, ids, cita } = {}) {
  const bloqueo = bloqueoPublicar(ctx, 'responder');
  if (bloqueo) return bloqueo;
  return html`<form class="form-post" method="post" autocomplete="off" action="/h/${thread.id}/responder" id="responder">
  <h2>Responder</h2>
  ${previa ? vistaPrevia('', cuerpo, ids) : ''}
  ${error ? html`<p class="error">${error}</p>` : ''}
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  <textarea name="cuerpo" rows="6" maxlength="${LIMITS.cuerpo}" required aria-label="Mensaje"${previa ? raw(' autofocus') : ''}${cita ? html` data-cita="${cita}"` : ''}>${cuerpo}</textarea>
  <p class="botones"><button>Publicar</button> <button class="secundario" name="vista" value="1" formnovalidate>Vista previa</button> <a class="boton secundario cancelar" href="/h/${thread.id}">Cancelar</a></p>
  <label class="ayuda"><input type="checkbox" name="sage" value="1"${sage ? raw(' checked') : ''}> sage: responder sin subir la publicación</label>
  <p class="ayuda">${AYUDA}</p>
</form>`;
}

export function tablon(ctx, { board, hilos, vista, pagina: actual, paginas, archivo, form }) {
  return html`<header class="tablon-cabecera">
  <h1>${board.nombre}${archivo ? ' · archivo' : ''}</h1>
  <p>${board.descripcion}</p>
  <p class="ayuda">${archivo
    ? html`<a href="/b/${board.slug}">Volver a las publicaciones activas</a>`
    : html`<a href="/b/${board.slug}/archivo">Archivo</a>`}</p>
</header>
${archivo ? '' : formHilo(ctx, board, form)}
${listado(ctx, hilos, vista, {})}
${paginacion(actual, paginas, vista === 'lista' ? { vista } : {})}`;
}

// resumen: versión para listados (texto recortado, sin reportar, sin ancla propia).
const abiertoPara = (p) => p.abierto !== false;

// Solo el admin: eliminar un mensaje desde la publicación, sin pasar por /mod. Dos pasos sin JavaScript
// (<details>): "Eliminar" abre la confirmación. Queda como "Eliminado por moderación" y en mod_log.
function eliminarAdmin(ctx, p) {
  return html`<details class="eliminar-admin"><summary>Eliminar</summary><form method="post" action="/mod/p/${p.id}/eliminar">
    <input type="hidden" name="_csrf" value="${ctx.csrf}"><input type="hidden" name="volver" value="/h/${p.thread_id}">
    <button class="enlace">Sí, eliminar No.${p.id}</button></form></details>`;
}

function vistaPost(ctx, p, { ids = new Set(), esOp = false, resumen = false }) {
  if (p.status === 'removed') {
    // Cuerpo vacío = lo borró su autor, solo o al borrar la cuenta (ver borrarMensaje y borrarCuenta en app.js).
    const quien = p.body === '' ? 'su autor' : 'moderación';
    return html`<article class="post respuesta retirado${p.ignorado ? ' ignorado' : ''}" id="p${p.id}"><p>No.${p.id} · Eliminado por ${quien}.</p></article>`;
  }
  const clases = ['post', esOp ? 'op' : 'respuesta', p.status === 'queued' ? 'en-revision' : '', p.ignorado ? 'ignorado' : '']
    .filter(Boolean)
    .join(' ');
  const meta = html`<span class="anon">Pseudoanónimo</span>
    <span class="id" title="Identifica a la misma persona dentro de esta publicación">ID ${p.author_id}</span>
    ${p.esAutorOp ? html`<span class="marca-op">OP</span>` : ''}
    ${p.esMio ? html`<span class="marca-vos" title="Solo lo ves vos">(vos)</span>` : ''}
    ${p.esNuevo && !resumen ? html`<span class="marca-nuevo" title="Desde tu visita anterior">nuevo</span>` : ''}
    ${hora(p.created_at)}
    <a class="num" href="#p${p.id}">No.${p.id}</a>
    ${p.sage ? html`<span class="sage">sage</span>` : ''}
    ${p.ignorado ? html`<span class="marca-ignorado">ignorado</span>` : ''}
    ${!resumen && ctx.user && p.status === 'published'
      ? p.esMio
        ? html`<a class="reportar" href="/p/${p.id}/borrar" rel="nofollow">Borrar</a>`
        : html`<a class="reportar" href="/p/${p.id}/reportar" rel="nofollow">Reportar</a><a class="reportar" href="/p/${p.id}/ignorar" rel="nofollow">${p.ignorado ? 'Dejar de ignorar' : 'Ignorar'}</a>`
      : ''}
    ${!resumen && ctx.user?.role === 'admin' && !p.esMio && p.status !== 'removed' ? eliminarAdmin(ctx, p) : ''}`;
  const cuerpo = html`${p.status === 'queued' ? html`<p class="nota">En revisión: por ahora solo lo ves vos.</p>` : ''}
  <div class="texto">${raw(formatear(resumen ? extracto(p.body, 800) : p.body, { idsLocales: ids }))}</div>
  ${!resumen && p.respuestas?.length
    ? html`<p class="respuestas">Respuestas: ${p.respuestas.map((n) => html`<a href="#p${n}">&gt;&gt;${n}</a> `)}</p>`
    : ''}
  ${!resumen && ctx.user && p.status === 'published' && abiertoPara(p)
    ? html`<p class="acciones-post"><a class="citar" href="?cita=${p.id}#responder">Responder</a></p>`
    : ''}`;
  // Ignorado: colapsado, solo la cabecera. Se despliega sin JavaScript (<details>).
  if (p.ignorado) {
    return html`<article class="${clases}" id="p${p.id}"><details><summary class="post-meta">${meta}</summary>${cuerpo}</details></article>`;
  }
  return html`<article class="${clases}" id="p${p.id}">
  <header class="post-meta">${meta}</header>
  ${cuerpo}
</article>`;
}

// Antes de lo ignorado, al final de un listado o de una publicación: cuántos hay y cómo se despliegan.
function separadorIgnorados(n, { singular, plural }) {
  if (!n) return '';
  return html`<p class="separador-ignorados" role="separator">${n === 1 ? `1 ${singular}` : `${n} ${plural}`}. Se ${n === 1 ? 'despliega' : 'despliegan'} tocando la cabecera.</p>`;
}

// Ignorar (/p/:id/ignorar): el mensaje y qué ignorar. El mensaje inicial ofrece al autor y a la
// publicación; una respuesta, al autor y a ese mensaje. Se puede elegir una cosa o las dos, y
// destildar lo que ya estaba ignorado para dejar de ignorarlo.
export function ignorar(ctx, { post, thread, volver, esOp, marcado }) {
  const opcion = (nombre, titulo, ayuda) =>
    html`<label class="opcion"><input type="checkbox" name="${nombre}" value="1"${marcado[nombre] ? raw(' checked') : ''}> <strong>${titulo}</strong> <span class="ayuda">${ayuda}</span></label>`;
  return html`<h1>Ignorar</h1>
<p class="ayuda">En <a href="${volver}">${thread.subject}</a>. Solo para vos: nadie más se entera y no se oculta para otros. Lo ignorado se ve colapsado y va al final.</p>
${vistaPost(ctx, post, { esOp, resumen: true })}
<form class="form-reportar" method="post" action="/p/${post.id}/ignorar">
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  ${opcion('autor', 'Ignorar autor', `Todos los mensajes de ID ${post.author_id} en esta publicación (en otras tiene otro ID).`)}
  ${esOp
    ? opcion('hilo', 'Ignorar hilo', 'La publicación: en la portada y en su sección va al final, colapsada, y no sube cuando le responden.')
    : opcion('mensaje', 'Ignorar mensaje', `Solo No.${post.id}.`)}
  <p class="botones"><button>Guardar</button> <a href="${volver}">Cancelar</a></p>
</form>`;
}

// Reportar un mensaje (/p/:id/reportar): el mensaje, como en los listados, y el motivo.
export function reportar(ctx, { post, thread, volver }) {
  return html`<h1>Reportar</h1>
<p class="ayuda">En <a href="${volver}">${thread.subject}</a>. Los mensajes reportados por varias personas se ocultan hasta que los mire un moderador.</p>
${vistaPost(ctx, post, { esOp: post.id === thread.op_post_id, resumen: true })}
<form class="form-reportar" method="post" action="/p/${post.id}/reportar">
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  <label>Motivo <select name="motivo">${NORMAS.map((n) => html`<option value="${n.id}">${n.titulo}</option>`)}</select></label>
  <p class="botones"><button>Enviar reporte</button> <a href="${volver}">Cancelar</a></p>
</form>`;
}

// Borrar un mensaje propio (/p/:id/borrar): el mensaje y la confirmación, o por qué todavía no se puede.
export function borrar(ctx, { post, thread, volver, motivo }) {
  return html`<h1>Borrar</h1>
<p class="ayuda">En <a href="${volver}">${thread.subject}</a>. ${post.id === thread.op_post_id ? 'Es el mensaje que abre la publicación: se borra la publicación entera, con todas sus respuestas.' : 'En su lugar queda "Eliminado por su autor".'}</p>
${vistaPost(ctx, post, { esOp: post.id === thread.op_post_id, resumen: true })}
${motivo
  ? html`<p class="nota">${motivo}</p><p class="botones"><a href="${volver}">Volver</a></p>`
  : html`<form class="form-reportar" method="post" action="/p/${post.id}/borrar">
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  <p class="ayuda">No se puede deshacer.</p>
  <p class="botones"><button>Sí, borrar</button> <a href="${volver}">Cancelar</a></p>
</form>`}`;
}

// Guardar para leer después: un formulario (sin JavaScript) que guarda o saca de guardados.
// El botón va en la línea de "← sección" y se asocia al formulario con form="guardar": un <form>
// adentro de un <p> hace que el navegador cierre el párrafo y el botón quede en otra línea.
function botonGuardar(ctx, thread, guardado) {
  if (!ctx.user || !thread.visible) return '';
  return html` · <button class="enlace" form="guardar">${guardado ? 'Sacar de guardados' : 'Guardar'}</button>`;
}

// Fijar (solo mods): mismo patrón que Guardar, un formulario suelto asociado con form="fijar".
function botonFijar(ctx, thread) {
  if (!esMod(ctx.user) || !thread.visible || thread.archived) return '';
  return html` · <button class="enlace" form="fijar">${thread.fijado ? 'Desfijar' : 'Fijar'}</button>`;
}

function formFijar(ctx, thread) {
  if (!esMod(ctx.user) || !thread.visible || thread.archived) return '';
  return html`<form id="fijar" method="post" action="/mod/h/${thread.id}/fijar"><input type="hidden" name="_csrf" value="${ctx.csrf}"></form>`;
}

const marcaFijada = (t) => (t.fijado ? html` <span class="marca-fijada">Fijada</span>` : '');

function formGuardar(ctx, thread, guardado) {
  if (!ctx.user || !thread.visible) return '';
  return html`<form id="guardar" method="post" action="/h/${thread.id}/guardar"><input type="hidden" name="_csrf" value="${ctx.csrf}">${guardado ? raw('<input type="hidden" name="quitar" value="1">') : ''}</form>`;
}

export function hilo(ctx, { thread, board, posts, ids, form, guardado = false }) {
  let estado = '';
  if (thread.archived) estado = html`<p class="aviso">Publicación archivada: se puede leer pero ya no acepta respuestas.</p>`;
  else if (thread.locked) estado = html`<p class="aviso">Publicación cerrada: llegó al límite de respuestas.</p>`;
  const abierto = thread.visible && !thread.archived && !thread.locked;
  const ultimo = Math.max(0, ...posts.map((p) => p.id)); // lo ignorado va al final: el último no siempre es el más nuevo
  // data-hilo/data-ultimo los usa /static/vivo.js para traer lo nuevo sin recargar. Sin JS, la
  // página funciona igual que siempre.
  // En las publicaciones largas, links para ir al final y volver arriba (sin JavaScript).
  const larga = posts.length > 8;
  return html`${formGuardar(ctx, thread, guardado)}${formFijar(ctx, thread)}<p class="ayuda" id="arriba"><a href="/b/${board.slug}">← ${board.nombre}</a>${marcaFijada(thread)}${botonGuardar(ctx, thread, guardado)}${botonFijar(ctx, thread)}${larga ? html` · <a href="#fin">↓ Ir al final</a>` : ''}</p>
<h1>${thread.subject}</h1>
${estado}
<div id="posts"${abierto ? raw(` data-hilo="${thread.id}" data-ultimo="${ultimo}"`) : ''}>
${postsSueltos(ctx, { thread, posts, ids, separador: true })}
</div>
<p id="vivo-aviso" class="ayuda" hidden></p>
${larga ? html`<p class="ayuda" id="fin"><a href="#arriba">↑ Volver arriba</a></p>` : html`<span id="fin"></span>`}
${abierto ? formRespuesta(ctx, thread, { ...form, ids }) : ''}
${abierto ? html`<script src="${estatico('vivo.js')}" defer></script>` : ''}
<script src="${estatico('citas.js')}" defer></script>`;
}

// separador: antes de la primera respuesta ignorada (van al final). /h/:id/nuevos no lo lleva: agrega
// mensajes sueltos al final de la página.
export function postsSueltos(ctx, { thread, posts, ids, separador = false }) {
  const abierto = thread.visible && !thread.archived && !thread.locked;
  const ignoradas = posts.filter((p) => p.ignorado && p.id !== thread.op_post_id);
  return html`${posts.map(
    (p) => html`${separador && p === ignoradas[0] ? separadorIgnorados(ignoradas.length, { singular: 'mensaje ignorado', plural: 'mensajes ignorados' }) : ''}${vistaPost(ctx, { ...p, abierto }, { ids, esOp: p.id === thread.op_post_id })}`,
  )}`;
}

export function normas() {
  return html`<h1>Normas</h1>
<p>Un filtro automático revisa cada mensaje antes de publicarlo. Los mensajes reportados por varias personas se ocultan hasta que los mire un moderador.</p>
<ol class="normas">${NORMAS.map((n) => html`<li><strong>${n.titulo}.</strong> ${n.texto}</li>`)}</ol>
<p>Quien no las respete puede ser suspendido. Abuso infantil, abuso sexual y violencia explícita: suspensión inmediata.</p>`;
}

// Ley 25.326 de Protección de Datos Personales (Argentina). Si cambia lo que se guarda en db.js,
// hay que cambiar esta página.
export function privacidad(ctx) {
  return html`<h1>Privacidad</h1>
<p>${ctx.siteName} es un foro de 421 Broadcasting Network (421.news), responsable de los datos que se describen acá. Contacto: <a href="mailto:admin@421.news">admin@421.news</a>.</p>

<h2>Qué guardamos</h2>
<ul>
  <li><strong>Un identificador de tu cuenta de Google.</strong> Es un número que Google asigna a cada cuenta. Sirve para que puedas volver a entrar y para poder suspender una cuenta que no respeta las <a href="/normas">normas</a>. Al entrar, Google nos muestra tu correo: lo usamos solo para saber si sos moderador y no lo guardamos. No pedimos tu nombre, tu foto ni tus contactos.</li>
  <li><strong>Lo que publicás</strong>, con la fecha. Para el resto de los usuarios es pseudoanónimo: cada persona aparece con un código distinto en cada publicación. Internamente, cada mensaje queda asociado a tu cuenta, para poder moderar.</li>
  <li><strong>Los mensajes que el filtro rechazó</strong>, con el motivo, para detectar abusos.</li>
  <li><strong>Los reportes que hacés</strong> y las decisiones de moderación sobre tus mensajes o tu cuenta.</li>
  <li><strong>Las publicaciones que guardás</strong>, para que las encuentres en Guardados. Solo las ves vos.</li>
  <li><strong>Lo que ignorás</strong> (una publicación, un mensaje o un autor dentro de una publicación), con la fecha, para mostrártelo colapsado y al final. Solo lo ves vos: a quien ignorás no le llega nada. De un autor se guarda el código con el que aparece en esa publicación, no su cuenta. Se borra al borrar la tuya.</li>
  <li><strong>Si escribís desde Gemini</strong>, la huella del certificado de tu programa de Gemini, vinculada a tu cuenta, y la fecha en que lo usaste por última vez. Podés desvincularlo en Mi cuenta.</li>
  ${ctx.horda ? html`<li><strong>Tus puntajes de HORDA</strong> (el juego de <a href="/horda">/horda</a>), si los guardás: puntos, oleada, bajas, duración de la partida y fecha. En la tabla pública aparecés con un código propio del juego, que no se puede cruzar con lo que publicás, o con el nombre que elijas para el juego (si lo elegís, lo ve todo el mundo en la tabla; no aparece en lo que publicás). Se borran al borrar tu cuenta.</li>` : ''}
  <li><strong>Estadísticas de uso, sin rastreo.</strong> Contamos cuántas páginas se ven por día y cuántas personas distintas, sin cookies ni IP guardadas: para no contar dos veces a la misma persona usamos un código anónimo que se descarta al día siguiente. Si tenés cuenta, registramos qué días entraste, solo para saber cuántos usuarios activos hay.</li>
  <li><strong>Una cookie de sesión</strong> (dura 30 días o hasta que salgas) otra de un solo uso durante el ingreso con Google y otra con la hora de tu última visita, que queda en tu navegador y sirve solo para marcar lo nuevo. Si elegís un tema o una vista de los listados, se guardan en dos cookies más (<code>tema</code> y <code>vista</code>). No usamos cookies de publicidad ni de analítica.</li>
</ul>

<h2>Con quién se comparte</h2>
<ul>
  <li><strong>Anthropic</strong> (Estados Unidos): ${ctx.jevActivo ? 'los mensajes que el primer filtro no ve claramente dentro de las normas pasan' : 'el texto de cada mensaje pasa'} por su modelo Claude para revisarlo antes de publicarse. Se envía solo el texto, sin datos de tu cuenta.</li>
  ${ctx.jevActivo
    ? html`<li><strong>TypeSafe</strong> (Estados Unidos): el texto de cada mensaje pasa primero por su modelo Jev. Si lo ve claramente dentro de las normas, se publica; si no, lo revisa Claude. Se envía solo el texto, sin datos de tu cuenta.</li>`
    : ctx.sombraActiva ? html`<li><strong>TypeSafe</strong> (Estados Unidos), durante una prueba: el texto de cada mensaje también pasa por su modelo Jev, para comparar filtros. No decide nada ni recibe datos de tu cuenta.</li>` : ''}
  <li><strong>Google</strong>: gestiona el ingreso con tu cuenta.</li>
  <li><strong>Railway</strong> (Estados Unidos): aloja el sitio y la base de datos. Como cualquier servidor, registra datos técnicos de las conexiones, como la dirección IP.</li>
</ul>
<p>Al borrar la cuenta queda solo un registro de que existió y de las decisiones de moderación que la afectaron, sin tus textos ni el identificador de Google.</p>
<p>No vendemos ni cedemos datos a nadie más. Solo los entregaríamos ante una orden judicial.</p>

<h2>Tus derechos</h2>
<p>Podés borrar tu cuenta y tus mensajes cuando quieras desde <a href="/cuenta">Cuenta</a>. Para pedir acceso a tus datos o corregirlos, escribí a <a href="mailto:admin@421.news">admin@421.news</a> desde el correo de la cuenta de Google con la que entrás. Respondemos dentro de los plazos de la Ley 25.326 (diez días para el acceso, cinco para la corrección o el borrado).</p>
<p>El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley Nº 25.326. La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control de la Ley Nº 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.</p>

<p class="ayuda">Última actualización: 25 de septiembre de 2026.</p>`;
}

// Cada ejemplo se muestra escrito y renderizado con el mismo formatear() que usan los posts, así
// la página no puede quedar desactualizada respecto de lo que el sitio realmente acepta.
const EJEMPLOS_FORMATO = [
  {
    codigo: '>texto',
    nombre: 'Cita',
    uso: 'Una línea que empieza con > se muestra como cita, en otro color. Sirve para citar una parte de otro mensaje o un texto de afuera. Vale por línea: para citar varias, poné > al principio de cada una.',
    ejemplo: '>los videojuegos no son arte\nNo estoy de acuerdo, y te digo por qué.',
  },
  {
    codigo: '>>123',
    nombre: 'Referencia a un post',
    uso: 'Dos > seguidos de un número de post (el No. que figura en cada mensaje) crean un link a ese mensaje. Así se le responde a alguien que no es el OP. El botón "Responder" de cada post lo escribe por vos, y el post citado muestra abajo "Respuestas" con los que lo citaron. Si el número es de otra publicación, el link lleva hasta allá.',
    ejemplo: '>>34\nSí, podés responderle a cualquiera.',
    ids: [34],
  },
  {
    codigo: '[spoiler]texto[/spoiler]',
    nombre: 'Spoiler',
    uso: 'Tapa el texto hasta que alguien pasa el mouse, lo toca o lo selecciona con el teclado. En el catálogo aparece como [spoiler]. Abre y cierra en la misma línea.',
    ejemplo: 'El final de la temporada: [spoiler]el narrador era el perro[/spoiler].',
  },
];

export function formato() {
  return html`<h1>Formato</h1>
<p>txt es solo texto: no hay negritas, imágenes ni links clickeables (las direcciones web se pueden escribir, pero no se convierten en links). Estos son los únicos códigos que el sitio reconoce.</p>
${EJEMPLOS_FORMATO.map(
  (e) => html`<section class="formato">
  <h2><code>${e.codigo}</code> · ${e.nombre}</h2>
  <p>${e.uso}</p>
  <div class="formato-ejemplo">
    <div><p class="ayuda">Escribís</p><pre>${e.ejemplo}</pre></div>
    <div><p class="ayuda">Se ve</p><div class="texto">${raw(formatear(e.ejemplo, { idsLocales: new Set(e.ids ?? []) }))}</div></div>
  </div>
</section>`,
)}
<h2>Otras cosas que conviene saber</h2>
<ul>
  <li><strong>sage</strong>: la casilla "sage" del formulario de respuesta publica tu mensaje sin subir la publicación al principio de la lista. Sirve para comentar algo menor sin darle visibilidad.</li>
  <li><strong>ID</strong>: cada persona tiene un código distinto en cada publicación. Dentro de una misma publicación, el mismo ID es la misma persona; en otra publicación, esa persona tiene otro.</li>
  <li><strong>OP</strong>: marca los mensajes de quien abrió la publicación.</li>
  <li><strong>(vos)</strong>: marca tus propios mensajes. Solo lo ves vos.</li>
  <li><strong>Saltos de línea</strong>: se respetan tal cual los escribís.</li>
  <li><strong>Largo</strong>: el asunto puede tener hasta ${LIMITS.asunto} caracteres y el mensaje hasta ${LIMITS.cuerpo}.</li>
  <li><strong>Frecuencia</strong>: entre un mensaje y otro tienen que pasar ${LIMITS.segEntrePosts} segundos, y ${LIMITS.segEntreHilos / 60} minutos entre dos publicaciones nuevas.</li>
</ul>
<p>Lo que se puede publicar y lo que no está en las <a href="/normas">normas</a>.</p>`;
}

export function buscar(ctx, { texto, resultados, pagina, paginas }) {
  // El fragmento viene de FTS con marcas \u0001/\u0002 alrededor de lo encontrado (el texto guardado
  // no puede tenerlas: limpiarTexto saca los controles). Se escapa todo y recién después se marca.
  const resaltar = (s) => raw(esc(s ?? '').replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>'));
  return html`<h1>Buscar</h1>
<form class="form-buscar" method="get" action="/buscar" role="search">
  <input type="search" name="q" value="${texto}" maxlength="100" placeholder="Palabras a buscar" aria-label="Buscar" ${texto ? '' : raw('autofocus')}>
  <button>Buscar</button>
</form>
${texto && !resultados.length ? html`<p class="ayuda">No encontré nada con eso.</p>` : ''}
${resultados.length
  ? html`<p class="ayuda">${resultados.total} ${resultados.total === 1 ? 'resultado' : 'resultados'}, incluido el archivo.</p>
<ol class="resultados">${resultados.map((r) => {
      const cabecera = html`<a class="res-asunto" href="/h/${r.thread_id}#p${r.id}">${r.subject}</a>
  <span class="ayuda">${boardBySlug(r.board)?.nombre ?? r.board} · No.${r.id}${r.es_op ? ' · mensaje inicial' : ''} · ${fecha(r.created_at)}${r.archived ? ' · archivada' : ''}</span>`;
      const fragmento = r.fragmento ? html`<p class="res-fragmento">${resaltar(r.fragmento)}</p>` : '';
      // De algo ignorado (la publicación, el mensaje o su autor): al final y plegado.
      if (r.ignorado) {
        const primero = r === resultados.find((x) => x.ignorado);
        return html`${primero ? html`<li class="separador">${separadorIgnorados(resultados.filter((x) => x.ignorado).length, { singular: 'resultado ignorado', plural: 'resultados ignorados' })}</li>` : ''}<li class="ignorado"><details><summary>${cabecera} <span class="marca-ignorado">ignorado</span></summary>${fragmento}</details></li>`;
      }
      return html`<li>
  ${cabecera}
  ${fragmento}
</li>`;
    })}</ol>
${paginacion(pagina, paginas, { q: texto })}`
  : ''}`;
}

export function sombra(ctx, { activa, mixto = false, total, cruce, gravesEscapados, desacuerdos, costo, simulacion = [], umbral = null, auditoria = null }) {
  // Solo se comparan los mensajes que vieron los dos: los que Jev aprobó solo ('no-consultado') no cuentan.
  const comparados = cruce.filter((c) => c.c !== 'no-consultado').reduce((s, c) => s + c.n, 0);
  const soloJev = cruce.filter((c) => c.c === 'no-consultado').reduce((s, c) => s + c.n, 0);
  const pct = (n, de = comparados) => (de ? `${Math.round((n / de) * 100)}%` : '—');
  const coinciden = cruce.filter((c) => c.c === c.j).reduce((s, c) => s + c.n, 0);
  const fila = (r) => {
    const resp = r.respuestas ? JSON.parse(r.respuestas) : {};
    const top = Object.entries(resp)
      .filter(([, a]) => a.type === 'noul')
      .sort((a, b) => b[1].noul - a[1].noul)
      .slice(0, 3)
      .map(([k, a]) => `${k} ${a.noul.toFixed(2)}`)
      .join(' · ');
    return html`<li><span class="ayuda">${fecha(r.created_at)} · Claude: ${r.claude_decision}${r.claude_rule && r.claude_rule !== 'ninguna' ? ` (${r.claude_rule})` : ''} · Jev: ${r.jev_decision}${r.jev_rule && r.jev_rule !== 'ninguna' ? ` (${r.jev_rule})` : ''}${r.jev_grave && r.jev_grave !== 'ninguna' ? ` · grave ${r.jev_grave}` : ''}</span>
  <p class="res-fragmento">${extracto(r.cuerpo ?? '', 280)}</p>
  <p class="ayuda">${top}</p></li>`;
  };
  return html`<h1>${mixto ? 'Filtro mixto: Jev + Claude' : 'Prueba Jev (en sombra)'}</h1>
<p class="ayuda">${mixto
  ? 'Activo: Jev mira cada mensaje primero y aprueba solo lo claramente limpio; todo lo demás lo decide Claude.'
  : activa ? 'Activa: cada mensaje que revisa Claude también lo revisa Jev, sin decidir nada.' : 'Apagada: falta TYPESAFE_API_KEY.'}</p>
<ul>
  <li>Mensajes que vio Jev: <strong>${total.n}</strong>${total.errores ? ` (${total.errores} con error de Jev, los decidió Claude)` : ''}</li>
  ${soloJev ? html`<li>Aprobados por Jev sin consultar a Claude: <strong>${soloJev}</strong> (${pct(soloJev, total.n - (total.errores ?? 0))})</li>` : ''}
  <li>Vistos por los dos: <strong>${comparados}</strong></li>
  <li>Coinciden en la decisión: <strong>${pct(coinciden)}</strong></li>
  <li>Graves que detectó Claude y a Jev se le escaparon: <strong>${gravesEscapados.length}</strong></li>
  <li>Costo de Jev hasta ahora: <strong>US$${costo.toFixed(4)}</strong> · demora promedio: ${total.ms ? Math.round(total.ms) : '—'} ms</li>
</ul>
<h2>Cruce de decisiones</h2>
<table class="cruce"><tr><th>Claude</th><th>Jev</th><th>Mensajes</th></tr>
${cruce.map((c) => html`<tr${c.c === c.j ? '' : raw(' class="distinto"')}><td>${c.c}</td><td>${c.j}</td><td>${c.n}</td></tr>`)}</table>
${auditoria ? html`<h2>Haiku primero, Sonnet si duda</h2>
<p class="ayuda">Claude modera con Haiku 5.5 y escala a Sonnet todo lo que Haiku no aprueba. Una muestra de lo que Haiku aprobó la revisa también Sonnet: si Sonnet lo hubiera frenado, aparece acá (eso es lo que se coló).</p>
<ul><li>Aprobados por Haiku y auditados: <strong>${auditoria.total}</strong></li>
<li>Sonnet los hubiera frenado: <strong>${auditoria.desacuerdos.length}</strong>${auditoria.total ? ` (${Math.round((auditoria.desacuerdos.length / auditoria.total) * 1000) / 10}%)` : ''}</li></ul>
${auditoria.desacuerdos.length ? html`<ul class="resultados">${auditoria.desacuerdos.map((r) => html`<li><span class="ayuda">${fecha(r.created_at)} · Sonnet: ${r.sonnet_decision}${r.sonnet_rule && r.sonnet_rule !== 'ninguna' ? ` (${r.sonnet_rule})` : ''}${r.sonnet_grave && r.sonnet_grave !== 'ninguna' ? ` · grave ${r.sonnet_grave}` : ''}</span><p class="res-fragmento">${extracto(r.cuerpo ?? '', 280)}</p></li>`)}</ul>` : ''}` : ''}
${simulacion.length ? html`<h2>Simulación de umbral</h2>
<p class="ayuda">Sobre los ${simulacion[0].consultas} mensajes que Jev le pasó a Claude. Con cada umbral, Jev aprobaría solo los que tengan todas las normas por debajo (y ningún grave). "Se colarían" = los que Jev aprobaría pero Claude rechazó o mandó a revisión.${umbral != null ? ` Umbral actual: ${umbral}.` : ''}</p>
<table class="cruce"><tr><th>Umbral</th><th>Consultas a Claude que se ahorran</th><th>Se colarían</th></tr>
${simulacion.map((s) => html`<tr${s.sePasan.length ? raw(' class="distinto"') : ''}><td>${s.umbral}</td><td>${s.ahorradas} (${s.consultas ? Math.round((s.ahorradas / s.consultas) * 100) : 0}%)</td><td>${s.sePasan.length}</td></tr>`)}</table>
${simulacion.filter((s) => s.sePasan.length).map((s) => html`<details><summary>Umbral ${s.umbral}: ${s.sePasan.length} se colarían</summary><ul class="resultados">${s.sePasan.slice(-40).reverse().map((r) => html`<li><span class="ayuda">${fecha(r.created_at)} · Claude: ${r.claude_decision}${r.claude_rule && r.claude_rule !== 'ninguna' ? ` (${r.claude_rule})` : ''}${r.claude_grave && r.claude_grave !== 'ninguna' ? ` · grave ${r.claude_grave}` : ''}</span><p class="res-fragmento">${extracto(r.cuerpo ?? '', 280)}</p></li>`)}</ul></details>`)}` : ''}
${gravesEscapados.length ? html`<h2>Graves que se le escaparon a Jev</h2><ul class="resultados">${gravesEscapados.map(fila)}</ul>` : ''}
<h2>Últimos desacuerdos</h2>
${desacuerdos.length ? html`<ul class="resultados">${desacuerdos.map(fila)}</ul>` : html`<p class="ayuda">Ninguno todavía.</p>`}`;
}

// Gráfico de líneas en SVG inline, sin JS, en el estilo del panel de analíticas de 421: curva suave,
// área rellena muy suave, un punto por día. Curva monótona (Fritsch-Carlson): no inventa picos ni
// baja de cero entre dos puntos. El detalle de cada día va en <title> sobre un área de toque ancha.
// Eje vertical en números redondos (0, intermedios y tope), con su valor en un margen a la izquierda.
// `resumen` = lo que va al lado del título después de "hoy" y "máximo" (el acumulado o el promedio).
// `datos` es una serie ([{ dia, n }]) o varias superpuestas ([{ nombre, datos, clase }], como en el
// panel de analíticas de 421): comparten ejes, la primera lleva el área y cada una su color por clase.
function lineas(titulo, datos, { formato = (n) => String(n), eje = (n) => n.toLocaleString('es-AR'), resumen = '', minPaso = 1 } = {}) {
  // Una capa con `oculta` no se dibuja ni cuenta para el eje; en la leyenda queda tachada, y si trae
  // `enlace`, la leyenda es el interruptor (links, sin JS: la página recarga con el eje reajustado).
  const todas = datos[0] && 'datos' in datos[0] ? datos : [{ nombre: titulo, datos, clase: '' }];
  const conLeyenda = todas.length > 1;
  const capas = todas.filter((c) => !c.oculta).length ? todas.filter((c) => !c.oculta) : todas.slice(0, 1);
  const varias = capas.length > 1;
  datos = capas[0].datos;
  const maximo = Math.max(0, ...capas.flatMap((c) => c.datos.map((d) => d.n)));
  // Paso redondo (1, 2, 2,5 o 5 por potencia de 10) para unas 3 divisiones, nunca menor que `minPaso`
  // (1 en los conteos, que no tienen medios; 0,01 en dólares).
  const bruto = Math.max(maximo, minPaso) / 3;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const redondo = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((v) => v >= bruto - 1e-9);
  const paso = Math.max(minPaso, Math.ceil(redondo / minPaso - 1e-9) * minPaso);
  const divisiones = Math.max(1, Math.ceil(maximo / paso - 1e-9));
  const max = divisiones * paso;
  const marcas = Array.from({ length: divisiones + 1 }, (_, k) => k * paso);
  const etiquetasY = marcas.map((v) => eje(Math.round(v * 100) / 100));
  const n = datos.length;
  const etiqueta = (dia) => dia.slice(8, 10) + '/' + dia.slice(5, 7);
  // Dos dibujos del mismo gráfico: ancho para escritorio (una columna) y el de siempre para el celular.
  // El SVG escala entero, texto incluido: con una sola proporción, los números quedaban enormes en una
  // columna ancha o ilegibles en el celular. El CSS muestra uno u otro.
  const dibujar = (W, H, clase) => {
    const arriba = 18;
    const base = H - 26;
    // Margen izquierdo según la etiqueta más larga (monoespaciada de 15px ≈ 9px por carácter).
    const x0 = Math.max(...etiquetasY.map((t) => t.length)) * 9 + 8;
    const ancho = W - x0;
    const pasoX = ancho / Math.max(1, n - 1);
    const yDe = (v) => base - (v / max) * (base - arriba);
    const f = (v) => v.toFixed(1);
    const trazar = (serie) => {
    const pts = serie.map((d, i) => [x0 + i * pasoX, yDe(d.n)]);
    // Pendientes monótonas.
    const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]);
    const pend = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
    const m = pts.map((_, i) => {
      if (i === 0) return pend[0] ?? 0;
      if (i === n - 1) return pend[n - 2] ?? 0;
      return pend[i - 1] * pend[i] <= 0 ? 0 : (pend[i - 1] + pend[i]) / 2;
    });
    for (let i = 0; i < n - 1; i++) {
      if (pend[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / pend[i];
      const b = m[i + 1] / pend[i];
      const h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * pend[i]; m[i + 1] = t * b * pend[i]; }
    }
    let curva = `M${f(pts[0][0])},${f(pts[0][1])}`;
    for (let i = 0; i < n - 1; i++) {
      const [xa, ya] = pts[i];
      const [xb, yb] = pts[i + 1];
      const d = (xb - xa) / 3;
      curva += `C${f(xa + d)},${f(ya + m[i] * d)} ${f(xb - d)},${f(yb - m[i + 1] * d)} ${f(xb)},${f(yb)}`;
    }
    return { pts, curva, area: `${curva}L${f(pts[n - 1][0])},${base}L${f(pts[0][0])},${base}Z` };
    };
    const trazos = capas.map((c) => trazar(c.datos));
    // Un punto por capa y día; el detalle del día (todas las capas) va en el <title> del área sensible.
    const puntos = datos
      .map((d, i) => {
        const x = trazos[0].pts[i][0];
        const circulos = trazos.map((t, k) => `<circle cx="${f(x)}" cy="${f(t.pts[i][1])}" r="3.5"${capas[k].clase ? ` class="${capas[k].clase}"` : ''}/>`).join('');
        const detalle = varias ? capas.map((c) => `${c.nombre} ${formato(c.datos[i].n, c.datos[i].dia)}`).join(' · ') : formato(d.n, d.dia);
        return `<g class="punto"><rect x="${f(x - pasoX / 2)}" y="0" width="${f(pasoX)}" height="${base}" class="hit"/>${circulos}<title>${etiqueta(d.dia)}: ${esc(detalle)}</title></g>`;
      })
      .join('');
    // Grilla y valores del eje vertical (el 0 va sobre la línea de base, que se dibuja aparte).
    const ejeY = marcas
      .map((v, k) => {
        const y = yDe(v);
        const linea = k === 0 ? '' : `<line x1="${x0}" x2="${W}" y1="${f(y)}" y2="${f(y)}" class="grilla"/>`;
        return `${linea}<text x="${x0 - 8}" y="${f(y + 5)}" text-anchor="end" class="eje-y">${esc(etiquetasY[k])}</text>`;
      })
      .join('');
    const ejeX = datos
      .map((d, i) => {
        const ultimo = i === n - 1;
        // Una fecha cada 7 días en 30; cada 14 o 21 en períodos más largos, para que no se encimen.
        const cada = 7 * Math.max(1, Math.ceil(n / 35));
        if (!(i % cada === 0 || ultimo) || (!ultimo && n - 1 - i < cada / 2)) return '';
        const [x, anclaje] = i === 0 ? [x0, 'start'] : ultimo ? [W, 'end'] : [x0 + i * pasoX, 'middle'];
        return `<text x="${f(x)}" y="${H - 4}" text-anchor="${anclaje}">${etiqueta(d.dia)}</text>`;
      })
      .join('');
    return `<svg class="${clase}" viewBox="-4 0 ${W + 8} ${H}" role="img" aria-label="${esc(titulo)}, últimos ${n} días">${ejeY}<line x1="${x0}" y1="${base + 0.5}" x2="${W}" y2="${base + 0.5}" class="base"/><path d="${trazos[0].area}" class="area${capas[0].clase ? ` ${capas[0].clase}` : ''}"/>${trazos.map((t, k) => `<path d="${t.curva}" class="linea${capas[k].clase ? ` ${capas[k].clase}` : ''}"/>`).join('')}${puntos}${ejeX}</svg>`;
  };
  const hoy = datos[n - 1]?.n ?? 0;
  return html`<figure class="grafico">
  <figcaption><strong>${titulo}</strong> <span class="ayuda">${conLeyenda ? '' : `hoy ${formato(hoy)} · `}máximo ${formato(maximo)}${resumen ? ` · ${resumen}` : ''}</span>${
    conLeyenda
      ? html`<span class="leyenda">${todas.map((c) => {
          const texto = html`<i aria-hidden="true"></i>${c.nombre}: hoy ${formato(c.datos[n - 1]?.n ?? 0)}`;
          const clase = `${c.clase}${c.oculta ? ' apagada' : ''}`;
          return c.enlace
            ? html`<a href="${c.enlace}" class="${clase}" aria-pressed="${c.oculta ? 'false' : 'true'}" title="${c.oculta ? 'Mostrar' : 'Ocultar'}">${texto}</a>`
            : html`<span class="${clase}">${texto}</span>`;
        })}</span>`
      : ''
  }</figcaption>
  ${raw(dibujar(1000, 200, 'ancho') + dibujar(600, 170, 'angosto'))}
</figure>`;
}

const usd = (n) => `US$${n.toFixed(2)}`;

const PERIODOS_ESTADISTICAS = [['30', '30 días'], ['60', '60 días'], ['90', '90 días'], ['siempre', 'Siempre']];

export const CAPAS_TRAFICO = ['organico', 'sintetico', 'total'];

export function estadisticas(ctx, { hoy, total, desdeVisitas, desdeOrganico, estimados = [], series, periodo = '30' }, { base = '/estadisticas', ocultar = [] } = {}) {
  // Sin serie de costo = la página pública (/estadisticas): no se muestra nada del costo de moderación
  // ni la apertura del tráfico en orgánico y sintético (ahí visitas y visitantes son el total).
  const conCosto = 'costo' in series;
  const conOrganico = 'vistasOrg' in series;
  const ultimo = (k) => series[k][series[k].length - 1]?.n ?? 0;
  const tiles = [
    ['Usuarios registrados', total],
    ['Cuentas nuevas hoy', ultimo('nuevas')],
    ['Usuarios activos hoy', ultimo('activos')],
    ['Visitas hoy', ultimo('vistas')],
    ['Visitantes hoy', ultimo('visitantes')],
    ...(conOrganico ? [['Visitantes orgánicos hoy', ultimo('visitantesOrg')], ['Visitantes sintéticos hoy', ultimo('visitantesSint')]] : []),
    ['Publicaciones hoy', ultimo('publicaciones')],
    ['Respuestas hoy', ultimo('respuestas')],
    ...(conCosto ? [['Costo de moderación hoy', usd(ultimo('costo'))]] : []),
  ];
  const nombres = { vistas: 'Visitas', visitantes: 'Visitantes únicos', activos: 'Usuarios activos', publicaciones: 'Publicaciones', respuestas: 'Respuestas', nuevas: 'Cuentas nuevas', costo: 'Costo de moderación (US$)',
    visitantesOrg: 'Visitantes orgánicos', visitantesSint: 'Visitantes sintéticos', vistasOrg: 'Visitas orgánicas', vistasSint: 'Visitas sintéticas' };
  // Gráficos: en la vista de mods, visitas y visitantes superponen orgánico, sintético y el total.
  // La tabla sigue teniendo una columna por serie.
  const graficos = ['vistas', 'visitantes', 'activos', 'publicaciones', 'respuestas', 'nuevas', ...(conCosto ? ['costo'] : [])];
  // Cada línea se prende y apaga desde la leyenda (?ocultar=organico,sintetico,total, vale para los dos
  // gráficos y se conserva al cambiar de período). La última que queda prendida no se puede apagar.
  const conQuery = (periodoV, ocultas) => {
    const q = [periodoV !== '30' ? `periodo=${periodoV}` : '', ocultas.length ? `ocultar=${ocultas.join(',')}` : ''].filter(Boolean).join('&');
    return q ? `${base}?${q}` : base;
  };
  const alternar = (c) => {
    const ocultas = ocultar.includes(c) ? ocultar.filter((x) => x !== c) : [...ocultar, c];
    if (ocultas.length >= CAPAS_TRAFICO.length) return null;
    return conQuery(periodo, CAPAS_TRAFICO.filter((x) => ocultas.includes(x)));
  };
  const capas = (k) => {
    const [org, sint] = k === 'vistas' ? ['vistasOrg', 'vistasSint'] : ['visitantesOrg', 'visitantesSint'];
    const g = k === 'vistas' ? 'as' : 'os';
    return [
      { nombre: `Orgánic${g}`, datos: series[org], clase: 'organico' },
      { nombre: `Sintétic${g}`, datos: series[sint], clase: 'sintetico' },
      { nombre: 'Total', datos: series[k], clase: 'total' },
    ].map((c) => ({ ...c, oculta: ocultar.includes(c.clase), enlace: alternar(c.clase) }));
  };
  const orden = ['vistas', 'visitantes', ...(conOrganico ? ['visitantesOrg', 'visitantesSint', 'vistasOrg', 'vistasSint'] : []), 'activos', 'publicaciones', 'respuestas', 'nuevas', ...(conCosto ? ['costo'] : [])];
  const estimado = (n, dia) => (estimados.includes(dia) ? `~${n} (estimado)` : String(n));
  const formatos = { costo: usd, vistas: estimado, visitantes: estimado };
  const dias = series.vistas.length;
  const rotulo = periodo === 'siempre' ? `Desde el principio (${series.vistas[0]?.dia}, ${dias} días)` : `Últimos ${dias} días`;
  const enlace = (v) => conQuery(v, ocultar);
  // Al lado del título: el acumulado del período. Visitantes únicos y usuarios activos no se suman
  // (la misma persona contaría una vez por cada día que entró): para esos va el promedio por día.
  const noSumables = ['visitantes', 'activos', 'visitantesOrg', 'visitantesSint'];
  const resumen = (k) => {
    const datos = series[k];
    const suma = datos.reduce((a, d) => a + d.n, 0);
    const aprox = ['vistas', 'visitantes'].includes(k) && datos.some((d) => estimados.includes(d.dia)) ? '~' : '';
    if (noSumables.includes(k)) return `promedio ${aprox}${Math.round(suma / datos.length).toLocaleString('es-AR')} por día`;
    return `acumulado ${aprox}${k === 'costo' ? usd(suma) : suma.toLocaleString('es-AR')}`;
  };
  const opciones = (k) => ({ formato: formatos[k], resumen: resumen(k), ...(k === 'costo' ? { eje: usd, minPaso: 0.01 } : {}) });
  return html`<h1>Estadísticas</h1>
<nav class="filtros-top" aria-label="Período"><p><span class="ayuda">Período:</span> ${PERIODOS_ESTADISTICAS.map(([v, n]) => html`<a href="${enlace(v)}"${v === periodo ? raw(' aria-current="true"') : ''}>${n}</a>`)}</p></nav>
<p class="ayuda">${rotulo}. Visitas contadas en el servidor, sin cookies ni IPs guardadas${desdeVisitas ? `, desde el ${desdeVisitas}` : ''}: antes de esa fecha no hay datos de visitas${estimados.length ? `, salvo ${estimados.join(', ')}, estimado con los requests que registró Railway (marcado con ~)` : ''}. "Usuarios activos" = cuentas que entraron al sitio ese día; los días anteriores se reconstruyeron con inicios de sesión, mensajes y reportes.${conOrganico ? ` Orgánico = vistas de navegadores que cargaron la página entera (piden /visto.css, un archivo sin caché del final de cada página); sintético = el resto, programas que solo bajan el HTML. Visitas y visitantes son la suma de los dos, lo que muestra la página pública. ${desdeOrganico ? `Se mide desde el ${desdeOrganico}; antes cuenta todo como orgánico.` : 'Todavía no se mide: todo cuenta como orgánico.'} Tocá una línea en la leyenda para ocultarla o mostrarla.` : ''}${conCosto ? ' "Costo de moderación" = Claude + Jev, estimado a precio de lista con los tokens de cada mensaje (no incluye pruebas del filtro).' : ''}</p>
<div class="tiles">${tiles.map(([k, v]) => html`<div class="tile"><span class="tile-n">${v.toLocaleString('es-AR')}</span><span class="tile-k">${k}</span></div>`)}</div>
<div class="graficos">${graficos.map((k) => lineas(nombres[k], conOrganico && ['vistas', 'visitantes'].includes(k) ? capas(k) : series[k], opciones(k)))}</div>
<details class="tabla-datos"><summary>Ver los números</summary>
<table class="cruce"><tr><th>Día</th>${orden.map((k) => html`<th>${nombres[k]}</th>`)}</tr>
${series.vistas
  .map((_, i) => html`<tr><td>${series.vistas[i].dia}</td>${orden.map((k) => html`<td>${(formatos[k] ?? String)(series[k][i].n, series[k][i].dia)}</td>`)}</tr>`)
  .reverse()}</table>
</details>`;
}

export function texto(ctx, { gemini } = {}) {
  const b = ctx.baseUrl;
  return html`<h1>Versión texto</h1>
<p>Todo txt se puede leer como texto puro, sin diseño: sirve para la terminal, conexiones lentas, lectores de pantalla o simplemente para leer tranquilo.</p>
<h2>En el navegador</h2>
<p>Agregá <code>.txt</code> al final de la dirección:</p>
<ul>
  <li>Portada: <a href="/index.txt">${b}/index.txt</a></li>
  <li>Una sección: <a href="/b/cultura.txt">${b}/b/cultura.txt</a></li>
  <li>Una publicación: <code>${b}/h/NÚMERO.txt</code></li>
  <li>Normas: <a href="/normas.txt">${b}/normas.txt</a></li>
  <li>Estadísticas públicas: <a href="/estadisticas.txt">${b}/estadisticas.txt</a> (30, 60, 90 días o desde siempre; sin gráficos).</li>
</ul>
<h2>En la terminal</h2>
<p>Con <code>curl</code>, <code>wget</code> o <code>httpie</code>, las direcciones de siempre responden en texto:</p>
<pre>curl ${b}
curl ${b}/b/juegos
curl ${b}/h/1 | less</pre>
<p class="ayuda">Poné la dirección con <code>https://</code> adelante (o usá <code>curl -L</code>): sin eso, curl se queda en la redirección a https y no muestra nada.</p>
${gemini
  ? html`<h2>En Gemini</h2>
<p>txt también es una cápsula de <a href="https://geminiprotocol.net/">Gemini</a>, la "internet chica": solo texto y links, sin publicidad ni rastreo. Se abre con un programa como <a href="https://gmi.skyjake.fi/lagrange/">Lagrange</a> (computadora y celular) o Amfora (terminal):</p>
<pre>${gemini}</pre>
<p class="ayuda">La primera vez, el programa te va a preguntar si confiás en el certificado de la cápsula: es el nuestro, aceptalo.</p>
<p>Desde Gemini también se puede publicar y responder. Tu programa tiene que usar un certificado de cliente (en Lagrange: Identidades → Nueva identidad). La primera vez que escribas, la cápsula te da un código para pegar en <a href="/cuenta#gemini">Mi cuenta</a>; desde ahí, lo que publiques cuenta como de tu cuenta, con las mismas normas y límites. Cada mensaje puede tener hasta unos 800 caracteres.</p>`
  : ''}
<p class="ayuda">La versión texto es para leer. Para publicar o responder se usa la web. Los spoilers no se pueden tapar en texto, así que ahí aparecen como [spoiler: leelo en la web].</p>`;
}

export function terminos(ctx) {
  return html`<h1>Términos de uso</h1>
<p>${ctx.siteName} es un foro de texto de 421 Broadcasting Network (421.news). Al entrar con tu cuenta y publicar, aceptás estos términos y las <a href="/normas">normas</a>.</p>

<h2>La cuenta</h2>
<ul>
  <li>Para publicar tenés que ser mayor de 18 años y entrar con una cuenta de Google.</li>
  <li>Una persona, una cuenta. Abrir otra para esquivar una suspensión es motivo de suspensión definitiva.</li>
  <li>Podés borrar tu cuenta cuando quieras desde <a href="/cuenta">Cuenta</a>.</li>
</ul>

<h2>Lo que publicás</h2>
<ul>
  <li>Sos responsable de lo que escribís. Que el foro sea pseudoanónimo para los demás no te exime ante la ley.</li>
  <li>Lo que publicás sigue siendo tuyo. Nos das permiso, gratis y sin exclusividad, para mostrarlo en el sitio mientras esté publicado.</li>
  <li>No publiques textos ajenos que no tengas derecho a reproducir.</li>
</ul>

<h2>Moderación</h2>
<ul>
  <li>Cada mensaje pasa por un filtro automático antes de publicarse, y los moderadores pueden retirar mensajes y suspender cuentas que no respeten las normas, sin aviso previo.</li>
  <li>El filtro puede equivocarse en los dos sentidos. Si rechaza algo que no debía, reformulalo; si deja pasar algo que no debía, reportalo.</li>
  <li>Para denunciar contenido ilegal o que infringe derechos de autor, usá el botón de reporte o escribí a <a href="mailto:admin@421.news">admin@421.news</a>.</li>
</ul>

<h2>El servicio</h2>
<ul>
  <li>El foro es gratuito y se ofrece tal como está. Puede cambiar, interrumpirse o cerrar.</li>
  <li>Si cambiamos estos términos, la fecha de abajo lo indica. Seguir usando el foro después del cambio implica aceptarlos.</li>
  <li>Rige la ley argentina. Cómo tratamos tus datos está en <a href="/privacidad">Privacidad</a>.</li>
</ul>

<p class="ayuda">Última actualización: 23 de septiembre de 2026.</p>`;
}

export function respuestas(ctx, { lista, mias = [] }) {
  const tipo = { comentario: 'comentó en tu publicación', respuesta: 'te respondió', guardado: 'comentó en una publicación que guardaste' };
  return html`<h1>Respuestas</h1>
<p class="ayuda">Comentarios en las publicaciones que abriste o guardaste, y mensajes que te citan con &gt;&gt;. Solo dentro del sitio: no mandamos mails ni notificaciones.</p>
${lista.length
  ? html`<ul class="avisos">${lista.map((n) => {
      // De algo ignorado: al final, sin contar como nueva y con el texto plegado.
      if (n.ignorado) {
        return html`${n === lista.find((x) => x.ignorado) ? html`<li class="separador">${separadorIgnorados(lista.filter((x) => x.ignorado).length, { singular: 'respuesta de algo que ignorás', plural: 'respuestas de cosas que ignorás' })}</li>` : ''}<li class="ignorado"><details><summary><a href="/h/${n.thread_id}#p${n.post_id}">${n.subject}</a> <span class="ayuda">· alguien ${tipo[n.tipo]} · ${fecha(n.created_at)} · <span class="marca-ignorado">ignorado</span></span></summary>
    <div class="extracto">${extracto(textoPlano(n.body), 200)}</div></details>
  </li>`;
      }
      return html`<li${n.leida ? '' : raw(' class="nueva"')}>
    <a href="/h/${n.thread_id}#p${n.post_id}">${n.subject}</a> <span class="ayuda">· alguien ${tipo[n.tipo]} · ${fecha(n.created_at)}${n.leida ? '' : ' · nueva'}</span>
    <div class="extracto">${extracto(textoPlano(n.body), 200)}</div>
  </li>`;
    })}</ul>`
  : html`<p>Todavía no hay respuestas.</p>`}
<h2>Donde participaste</h2>
${mias.length
  ? html`<ul class="mias">${mias.map((t) => html`${filaIgnorada(t, mias)}<li${t.ignorado ? raw(' class="ignorado"') : ''}><a href="/h/${t.id}">${t.subject}</a> <span class="ayuda">· ${boardBySlug(t.board)?.nombre ?? t.board} · ${t.reply_count} respuestas · tu último mensaje: ${fecha(t.ultima)}</span>${t.ignorado ? marcaIgnorada(t) : ''}</li>`)}</ul>`
  : html`<p class="ayuda">Todavía no publicaste nada.</p>`}
<p class="ayuda">Solo lo ves vos. En cada publicación, tus mensajes aparecen marcados con "(vos)".</p>`;
}

// En una lista de publicaciones (<ul>): el separador antes de la primera ignorada.
const filaIgnorada = (t, lista) =>
  t.ignorado && t === lista.find((x) => x.ignorado)
    ? html`<li class="separador">${separadorIgnorados(lista.filter((x) => x.ignorado).length, PUBLICACIONES_IGNORADAS)}</li>`
    : '';

export function guardados(ctx, { lista }) {
  return html`${cabeceraCuenta('/guardados')}
<p class="ayuda">Publicaciones que guardaste para leer después. Solo las ves vos. Cuando alguien comenta en una, te avisa en Respuestas. Se guardan o se sacan con el botón "Guardar" de cada publicación.</p>
${lista.length
  ? html`<ul class="mias">${lista.map((t) => html`${filaIgnorada(t, lista)}<li${t.ignorado ? raw(' class="ignorado"') : ''}><a href="/h/${t.id}">${t.subject}</a> <span class="ayuda">· ${boardBySlug(t.board)?.nombre ?? t.board} · ${t.reply_count} respuestas · ${fecha(t.bumped_at)}${t.archived ? ' · archivada' : ''}</span>${t.ignorado ? marcaIgnorada(t) : ''}</li>`)}</ul>`
  : html`<p>Todavía no guardaste nada.</p>`}`;
}

// Lo que ignora la cuenta, con un botón para dejar de ignorar cada cosa.
export function ignorados(ctx, { lista }) {
  const QUE = { hilo: 'Publicación', mensaje: 'Mensaje', autor: 'Autor' };
  const fila = (f) => {
    const donde = f.subject
      ? f.tipo === 'hilo'
        ? html`<a href="/h/${f.thread_id}">${f.subject}</a>`
        : f.tipo === 'mensaje'
          ? html`<a href="/h/${f.thread_id}#p${f.id}">No.${f.id}</a> en <a href="/h/${f.thread_id}">${f.subject}</a>`
          : html`ID ${f.id} en <a href="/h/${f.thread_id}">${f.subject}</a>`
      : html`<span class="ayuda">${f.tipo === 'autor' ? `ID ${f.id}` : f.tipo === 'mensaje' ? `No.${f.id}` : ''} (ya no está a la vista)</span>`;
    return html`<li><strong>${QUE[f.tipo]}:</strong> ${donde} <span class="ayuda">· desde ${fecha(f.ignored_at)}</span>
  <form method="post" action="/ignorados/quitar" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><input type="hidden" name="tipo" value="${f.tipo}"><input type="hidden" name="id" value="${f.id}"><button>Dejar de ignorar</button></form>
  ${f.extracto ? html`<div class="extracto">${f.extracto}</div>` : ''}</li>`;
  };
  return html`${cabeceraCuenta('/ignorados')}
<p class="ayuda">Lo que elegiste ignorar. Solo lo ves vos: nadie más se entera y no se oculta para otros. En el foro, lo ignorado se ve colapsado y va al final. Un autor se ignora dentro de una publicación (su ID cambia en cada una).</p>
${lista.length ? html`<ul class="mias">${lista.map(fila)}</ul>` : html`<p>No estás ignorando nada.</p>`}`;
}

// Mis posteos (2026-10-31, pedido del usuario): por defecto las publicaciones que abrió la cuenta; con
// ?ver=mensajes, todo lo que escribió. Más nuevo primero, de a 50.
export function mios(ctx, { ver, lista, totales, pagina, paginas }) {
  const pestaña = (v, nombre, n) => (ver === v
    ? html`<strong aria-current="page">${nombre} (${n})</strong>`
    : html`<a href="/mios${v === 'mensajes' ? '?ver=mensajes' : ''}">${nombre} (${n})</a>`);
  const estado = (t) => [t.archived ? 'archivada' : t.locked ? 'cerrada' : '', t.status === 'queued' ? 'en revisión' : ''].filter(Boolean).map((x) => ` · ${x}`).join('');
  return html`${cabeceraCuenta('/mios')}
<p class="filtros-top">${pestaña('publicaciones', 'Publicaciones que abriste', totales.publicaciones)} · ${pestaña('mensajes', 'Todos tus mensajes', totales.mensajes)}</p>
<p class="ayuda">Lo más nuevo primero. Solo lo ves vos. Dónde te respondieron está en <a href="/respuestas">Respuestas</a>.</p>
${!lista.length
  ? html`<p>${ver === 'mensajes' ? 'Todavía no escribiste nada.' : 'Todavía no abriste ninguna publicación.'}</p>`
  : ver === 'mensajes'
    ? html`<ul class="mias">${lista.map((p) => html`<li><a href="/h/${p.thread_id}#p${p.id}">${p.subject}</a> <span class="ayuda">· ${boardBySlug(p.board)?.nombre ?? p.board} · ${fecha(p.created_at)}${p.id === p.op_post_id ? ' · abriste esta publicación' : ''}${p.status === 'queued' ? ' · en revisión' : ''}</span>
  <div class="extracto">${extracto(textoPlano(p.body), 200)}</div></li>`)}</ul>`
    : html`<ul class="mias">${lista.map((t) => html`<li><a href="/h/${t.id}">${t.subject}</a> <span class="ayuda">· ${boardBySlug(t.board)?.nombre ?? t.board} · ${fecha(t.created_at)} · ${t.reply_count} ${t.reply_count === 1 ? 'respuesta' : 'respuestas'}${estado(t)}</span>
  <div class="extracto">${extracto(textoPlano(t.body), 200)}</div></li>`)}</ul>`}
${paginacion(pagina, paginas, ver === 'mensajes' ? { ver } : {})}`;
}

export function cuenta(ctx, { suspendida, error, llaves = [], geminiUrl = null } = {}) {
  return html`${cabeceraCuenta('/cuenta')}
<p>Para el resto del foro sos pseudoanónimo. De tu cuenta de Google solo guardamos un identificador (ver <a href="/privacidad">Privacidad</a>). Lo que está en estas pestañas lo ves solo vos.</p>
${preferencias(ctx.tema, ctx.vista)}
${geminiUrl ? gemini(ctx, llaves, geminiUrl) : ''}
<h2>Borrar la cuenta</h2>
<p>Se borra el texto de todos tus mensajes, los que el filtro te rechazó y los reportes que hiciste. Donde había un mensaje tuyo va a decir "Eliminado por su autor". Las publicaciones que abriste se borran enteras, con todas sus respuestas. No se puede deshacer.</p>
${error ? html`<p class="error">${error}</p>` : ''}
${suspendida
  ? html`<p>Mientras dure la suspensión no se puede borrar la cuenta. Si necesitás que borremos tus datos, escribí a <a href="mailto:admin@421.news">admin@421.news</a>.</p>`
  : html`<form class="form-post" method="post" action="/cuenta/borrar">
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  <label class="ayuda"><input type="checkbox" name="confirmar" value="1" required> Entiendo que se borra todo y no se puede deshacer.</label>
  <p><button>Borrar mi cuenta</button></p>
</form>`}`;
}

// Certificados de cliente de Gemini vinculados a la cuenta (se identifican por su huella).
function gemini(ctx, llaves, geminiUrl) {
  const corta = (h) => `${h.slice(0, 11)}…${h.slice(-5)}`;
  return html`<h2 id="gemini">Gemini</h2>
<p>Podés publicar y responder desde la <a href="/texto">cápsula Gemini</a> (${geminiUrl}). Tu programa de Gemini se identifica con un certificado: la primera vez que escribas te va a dar un código para pegar acá. El certificado solo no alcanza: lo que publiques cuenta como de esta cuenta, con las mismas normas y límites.</p>
<form class="form-post" method="post" action="/cuenta/gemini">
  <input type="hidden" name="_csrf" value="${ctx.csrf}">
  <label>Código <input type="text" name="codigo" required maxlength="20" autocomplete="off" placeholder="TXT-XXXXXX"></label>
  <p><button>Vincular</button></p>
</form>
${llaves.length
  ? html`<ul class="mias">${llaves.map((l) => html`<li><code>${corta(l.huella)}</code> <span class="ayuda">· vinculado ${fecha(l.created_at)}${l.ultimo_uso ? html` · último uso ${fecha(l.ultimo_uso)}` : ''}</span>
  <form method="post" action="/cuenta/gemini/desvincular" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><input type="hidden" name="huella" value="${l.huella}"><button>Desvincular</button></form></li>`)}</ul>`
  : html`<p class="ayuda">No tenés certificados vinculados.</p>`}`;
}

function preferencias(tema, vista) {
  // "sistema" = sin cookie: sigue a prefers-color-scheme (claro u oscuro). Marcado = lo elegido de verdad.
  const opciones = [['auto', 'sistema', !tema], ...Object.keys(COLOR_TEMA).map((v) => [v, v, tema === v])];
  // Los listados no tienen "sistema": son dos y el catálogo es el default.
  const vistas = [['catalogo', 'catálogo'], ['lista', 'lista']];
  return html`<h2>Preferencias</h2>
<p class="ayuda">Tema</p>
<p class="temas">${opciones.map(([valor, nombre, actual]) => html`<a href="/tema?t=${valor}&amp;volver=%2Fcuenta" rel="nofollow"${actual ? raw(' aria-current="true"') : ''}><span class="muestra muestra-${valor}" aria-hidden="true">Aa</span> ${nombre}</a>`)}</p>
<p class="ayuda">Listados</p>
<p class="opciones">${vistas.map(([valor, nombre]) => html`<a href="/vista?v=${valor}&amp;volver=%2Fcuenta" rel="nofollow"${vista === valor ? raw(' aria-current="true"') : ''}>${nombre}</a>`)}</p>`;
}

export function entrar(ctx, { google, prueba, error, volver = '/' } = {}) {
  const conVuelta = volver !== '/';
  return html`<h1>Entrar</h1>
<p>En el foro nadie ve con qué cuenta entraste: todos los mensajes son pseudoanónimos. De tu cuenta de Google solo se guarda un identificador, para poder suspenderla si no respeta las normas. El correo no se guarda. <a href="/privacidad">Privacidad</a></p>
${error ? html`<p class="error">${error}</p>` : ''}
${google ? html`<p><a class="boton" href="/auth/google${conVuelta ? `?volver=${encodeURIComponent(volver)}` : ''}">Entrar con Google</a></p>` : ''}
${prueba
  ? html`<form class="form-post" method="post" action="/entrar/prueba">
  <p class="aviso">Modo desarrollo: no hay credenciales de Google cargadas. Este acceso de prueba no existe en producción.</p>
  ${conVuelta ? html`<input type="hidden" name="volver" value="${volver}">` : ''}
  <label>Nombre de prueba <input type="text" name="nombre" required maxlength="40"></label>
  <label class="ayuda"><input type="checkbox" name="admin" value="1"> Entrar como admin</label>
  <p><button>Entrar</button></p>
</form>`
  : ''}`;
}

// Contexto de un mensaje en /mod: la publicación, lo que cita y los mensajes de justo antes.
function contextoMod(c, seccion) {
  if (!c) return '';
  const linea = (p, etiqueta) => html`<li><a href="/h/${c.hilo.id}#p${p.id}">No.${p.id}</a>${etiqueta}: <span class="ctx-texto">${extracto(p.body, 400)}</span></li>`;
  return html`<details class="contexto-mod" open><summary>Contexto: «${c.hilo.subject}»${seccion ? ` en ${seccion}` : ''} · <a href="/h/${c.hilo.id}">abrir</a></summary>
  <ul>
    ${c.previos.map((p) => linea(p, ''))}
    ${c.citados.map((p) => linea(p, html` <strong>(citado${p.status === 'removed' ? ', retirado' : ''})</strong>`))}
  </ul>
</details>`;
}

function botonMod(ctx, id, accion, texto) {
  return html`<form method="post" action="/mod/p/${id}/${accion}" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button>${texto}</button></form>`;
}

function itemMod(ctx, p) {
  const filtro = [p.mod_decision, p.mod_rule !== 'ninguna' ? p.mod_rule : null, p.mod_reason].filter(Boolean).join(' · ');
  return html`<article class="post">
  <header class="post-meta">
    <a href="/h/${p.thread_id}#p${p.id}">No.${p.id}</a>
    <span>${p.board_nombre} · ${p.subject}</span>
    <span>cuenta #${p.user_id}, creada ${fecha(p.user_created)}</span>
    <span>${p.eliminados} eliminados antes</span>
    ${hora(p.created_at)}
  </header>
  ${contextoMod(p.contexto)}
  <div class="texto">${raw(formatear(p.body))}</div>
  <p class="ayuda">Filtro: ${filtro || '—'}</p>
  ${p.reportes ? html`<p class="ayuda">Reportes: ${p.reportes}</p>` : ''}
  <div class="acciones">
    ${p.status === 'queued' ? botonMod(ctx, p.id, 'aprobar', 'Aprobar') : ''}
    ${botonMod(ctx, p.id, 'eliminar', 'Eliminar')}
    ${p.status === 'published' && p.reportes ? botonMod(ctx, p.id, 'descartar', 'Descartar reportes') : ''}
    <form method="post" action="/mod/p/${p.id}/banear" class="banear">
      <input type="hidden" name="_csrf" value="${ctx.csrf}">
      <input type="number" name="dias" value="7" min="1" max="3650" aria-label="Días"> días
      <input type="text" name="motivo" placeholder="Motivo" required aria-label="Motivo">
      <button>Eliminar y suspender</button>
    </form>
  </div>
</article>`;
}

export function mod(ctx, { cola, reportados, graves = [], hordaPuntajes = null }) {
  const graveTexto = { menores: 'abuso infantil (permanente)', abuso: 'abuso (30 días)', violencia_explicita: 'violencia explícita (30 días)' };
  return html`<h1>Moderación</h1>
<h2>Suspensiones automáticas (${graves.length})</h2>
<p class="ayuda">Tolerancia cero: el filtro rechazó el mensaje y suspendió la cuenta. Si fue un error, levantá la suspensión.</p>
${graves.length
  ? graves.map((g) => html`<article class="post en-revision">
  <header class="post-meta"><span>${graveTexto[g.grave] ?? g.grave}</span>${hora(g.created_at)}</header>
  <p class="nota">${g.reason ?? ''}</p>
  ${g.contexto ? '' : html`<p class="ayuda">Publicación nueva en ${g.board_nombre}.</p>`}
  ${contextoMod(g.contexto, g.board_nombre)}
  <div class="texto">${g.subject ? html`<strong>${g.subject}</strong><br>` : ''}${g.body}</div>
  ${g.banned_until && g.banned_until > ctx.ahora
    ? html`<form method="post" action="/mod/u/${g.user_id}/levantar" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button>Levantar suspensión</button></form>`
    : html`<p class="ayuda">Suspensión levantada o vencida.</p>`}
</article>`)
  : html`<p class="ayuda">Ninguna.</p>`}
<h2>En revisión (${cola.length})</h2>
${cola.length ? cola.map((p) => itemMod(ctx, p)) : html`<p class="ayuda">Nada pendiente.</p>`}
<h2>Reportados (${reportados.length})</h2>
${reportados.length ? reportados.map((p) => itemMod(ctx, p)) : html`<p class="ayuda">Sin reportes abiertos.</p>`}
${hordaPuntajes
  ? html`<h2 id="horda">HORDA: puntajes más altos</h2>
<p class="ayuda">El juego corre en el navegador: un puntaje inflado pero posible pasa la validación. Si uno no cierra (muchos puntos para pocas bajas o pocos segundos), borralo. Si un nombre es ofensivo o se hace pasar por alguien, borrá el nombre: la cuenta vuelve a aparecer con su ID y puede elegir otro. Las dos cosas quedan en el registro.</p>
${hordaPuntajes.length
  ? html`<table class="cruce"><tr><th>Jugador</th><th>Puntos</th><th>Oleada</th><th>Bajas</th><th>Segundos</th><th>Cuándo</th><th></th></tr>
${hordaPuntajes.map((h) => html`<tr><td>${h.nombre ? html`${h.nombre} (${h.jugador}) <form method="post" action="/mod/horda/${h.id}/nombre/borrar" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button>Borrar nombre</button></form>` : h.jugador}</td><td>${h.puntos}</td><td>${h.oleada}</td><td>${h.bajas}</td><td>${h.segundos}</td><td>${hora(h.created_at)}</td><td><form method="post" action="/mod/horda/${h.id}/borrar" class="en-linea"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button>Borrar</button></form></td></tr>`)}
</table>`
  : html`<p class="ayuda">Todavía no hay puntajes.</p>`}`
  : ''}`;
}

// HORDA (/horda): el juego ocupa toda la ventana con un canvas. Sin la barra del sitio: el juego usa
// el teclado entero. JS y CSS en public/ (CSP sin inline); la fuente es propia (public/press-start-2p.woff2).
export function horda(ctx) {
  return `<!doctype html>${html`<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HORDA · ${ctx.siteName}</title>
<meta name="description" content="HORDA, el juego de 421: un mago contra la horda. Guardá tu puntaje con tu cuenta de ${ctx.siteName}.">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/static/favicon-32.png" sizes="32x32" type="image/png">
<link rel="preload" href="/static/press-start-2p.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${estatico('horda.css')}">
</head>
<body>
<canvas id="c"></canvas>
<form id="nombre" class="nombre" hidden>
<label for="nombre-campo">TU NOMBRE PARA LA TABLA</label>
<input id="nombre-campo" name="nombre" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done">
<p class="nombre-ayuda">DE 3 A 12: LETRAS, NUMEROS, PUNTO, GUION O GUION BAJO. ES UNICO Y LO VE TODO EL MUNDO. SE PUEDE CAMBIAR UNA VEZ POR DIA.</p>
<p id="nombre-aviso" class="nombre-aviso" role="status"></p>
<div class="nombre-botones"><button type="submit" id="nombre-guardar">GUARDAR</button><button type="button" id="nombre-cancelar">CANCELAR</button></div>
</form>
<script src="${estatico('horda.js')}"></script>
</body>
</html>`}`;
}
