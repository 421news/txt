// Versión sin HTML de las páginas de lectura, para texto plano (.txt, curl) y Gemini.
//
// Cada página se arma una sola vez como un "documento": una lista de bloques neutros (título,
// párrafo, cita, link, separador). Después un traductor lo escribe en el formato que toque:
// aTexto() para texto plano y aGemtext() para Gemini. Así las dos versiones muestran lo mismo.
//
// Los links llevan una `ruta` lógica del sitio (/h/12, /b/cultura?pagina=2). Cada traductor la
// convierte en su dirección: https://…/h/12.txt en texto plano, /h/12 dentro de la cápsula Gemini.
// Los que solo tienen sentido en la web (publicar, entrar) van con `web: true`. Un bloque con
// `solo: 'gemini'` o `solo: 'texto'` sale únicamente en ese formato (en Gemini se puede escribir).

import { BOARDS, GRUPOS, LIMITS, boardBySlug } from './config.js';
import { NORMAS } from './normas.js';
import { extracto, textoPlano } from './format.js';
import { fecha, kilosTexto } from './views.js';

const t = (nivel, texto) => ({ tipo: 'titulo', nivel, texto });
const p = (texto) => ({ tipo: 'parrafo', texto });
const link = (ruta, texto, web = false) => ({ tipo: 'link', ruta, texto, web });
const sep = () => ({ tipo: 'separador' });

// Los spoilers no se pueden tapar en texto plano: se reemplazan por un aviso.
const sinSpoilers = (texto) => texto.replace(/\[spoiler\][\s\S]*?\[\/spoiler\]/g, '[spoiler: leelo en la web]');

function encabezado(siteName) {
  return [
    t(1, `${siteName} · foro de texto de 421`),
    { ...p('Solo texto, pseudoanónimo y moderado. Para publicar o responder, entrá desde la web.'), solo: 'texto' },
    { ...p('Solo texto, pseudoanónimo y moderado. Para escribir desde acá, tu programa de Gemini tiene que usar un certificado vinculado a una cuenta de txt (la primera vez te da un código para pegar en la web).'), solo: 'gemini' },
    { tipo: 'menu', items: [link('/', 'Portada'), link('/secciones', 'Secciones'), link('/top', 'Más comentadas'), link('/estadisticas', 'Estadísticas'), ...BOARDS.map((b) => link(`/b/${b.slug}`, b.nombre)), link('/normas', 'Normas')] },
    { ...link('/publicar', 'Publicar'), solo: 'gemini' },
    sep(),
  ];
}

// Lo que ignora quien lee (con sesión) va al final, después de este aviso, y sin el texto: solo el título
// o la cabecera, como colapsado en la web.
const avisoIgnorados = (n, singular, plural) => p(`${n === 1 ? `1 ${singular}` : `${n} ${plural}`}.`);

function listaHilos(hilos, { conTablon, userId }) {
  if (!hilos.length) return [p('No hay publicaciones todavía.')];
  const ignoradas = hilos.filter((h) => h.ignorado);
  return hilos.flatMap((h) => {
    const marca = h.ignorado ? '[Ignorada] ' : h.fijado ? '[Fijada] ' : '';
    const titulo = link(`/h/${h.id}`, `${marca}${conTablon ? `[${boardBySlug(h.board)?.nombre ?? h.board}] ` : ''}${h.subject} (${h.reply_count} ${h.reply_count === 1 ? 'respuesta' : 'respuestas'})`);
    const acciones = userId == null ? [] : [
      { ...link(`/h/${h.id}/guardar${h.guardado ? '/quitar' : ''}`, h.guardado ? '↳ Sacar de guardados' : '↳ Guardar'), solo: 'gemini' },
      ...(h.op_user_id === userId ? [] : [{ ...link(`/p/${h.op_post_id}/ignorar`, '↳ Ignorar / dejar de ignorar'), solo: 'gemini' }]),
    ];
    if (h.ignorado) return [...(h === ignoradas[0] ? [avisoIgnorados(ignoradas.length, 'publicación ignorada', 'publicaciones ignoradas')] : []), titulo, ...acciones, { ...sep(), solo: 'gemini' }];
    return [titulo, { tipo: 'detalle', texto: `${fecha(h.bumped_at)} · ${extracto(textoPlano(h.op_body), 160)}` }, ...acciones, { ...sep(), solo: 'gemini' }];
  });
}

function paginacion(ruta, pagina, paginas) {
  if (paginas <= 1) return [];
  const bloques = [sep(), p(`Página ${pagina} de ${paginas}`)];
  const con = (n) => (n > 1 ? `${ruta}${ruta.includes('?') ? '&' : '?'}pagina=${n}` : ruta);
  if (pagina > 1) bloques.push(link(con(pagina - 1), '← Página anterior'));
  if (pagina < paginas) bloques.push(link(con(pagina + 1), 'Página siguiente →'));
  return bloques;
}

export function docPortada({ siteName, hilos, pagina, paginas, masComentadas, userId }) {
  return [
    ...encabezado(siteName), t(2, 'Últimas publicaciones'),
    ...listaHilos(hilos, { conTablon: true, userId }), ...paginacion('/', pagina, paginas),
    ...(masComentadas ? [sep(), t(2, 'Más comentadas'),
      t(3, 'Abiertas'), ...ranking(masComentadas.abiertas),
      t(3, 'Archivadas'), ...ranking(masComentadas.archivadas),
      link('/top', 'Ver todas las más comentadas')] : []),
  ];
}

export function docTablon({ siteName, board, hilos, pagina, paginas, archivo, userId }) {
  const ruta = archivo ? `/b/${board.slug}/archivo` : `/b/${board.slug}`;
  return [
    ...encabezado(siteName),
    t(2, archivo ? `Archivo de ${board.nombre}` : board.nombre),
    p(board.descripcion),
    ...(archivo ? [] : [link(`/b/${board.slug}/archivo`, `Archivo de ${board.nombre}`)]),
    ...listaHilos(hilos, { conTablon: false, userId }),
    ...paginacion(ruta, pagina, paginas),
  ];
}

export function docHilo({ siteName, thread, board, posts, guardado = null }) {
  const bloques = [
    ...encabezado(siteName),
    t(2, thread.subject),
    link(`/b/${board.slug}`, `Sección ${board.nombre}`),
  ];
  if (thread.archived) bloques.push(p('Publicación archivada: se puede leer pero ya no acepta respuestas.'));
  else if (thread.locked) bloques.push(p('Publicación cerrada: llegó al límite de respuestas.'));
  if (!thread.archived && !thread.locked) bloques.push({ ...link(`/h/${thread.id}/responder`, 'Responder'), solo: 'gemini' });
  if (guardado !== null) {
    bloques.push({ ...link(`/h/${thread.id}/guardar${guardado ? '/quitar' : ''}`, guardado ? 'Sacar de guardados' : 'Guardar'), solo: 'gemini' });
    bloques.push({ ...link('/guardados', 'Guardados'), solo: 'gemini' });
  }
  bloques.push(link(`/h/${thread.id}`, 'Responder en la web', true));
  const ignorados = posts.filter((x) => x.ignorado && x.id !== thread.op_post_id);
  for (const post of posts) {
    if (post === ignorados[0]) bloques.push(sep(), avisoIgnorados(ignorados.length, 'mensaje ignorado', 'mensajes ignorados'));
    bloques.push(sep());
    if (post.status === 'removed') {
      bloques.push(p(`No.${post.id} · Eliminado por ${post.body === '' ? 'su autor' : 'moderación'}.`));
      continue;
    }
    const marcas = [post.esAutorOp ? 'OP' : null, post.sage ? 'sage' : null].filter(Boolean).join(' · ');
    bloques.push(t(3, `No.${post.id} · ID ${post.author_id}${marcas ? ` · ${marcas}` : ''} · ${fecha(post.created_at)}${post.ignorado ? ' · ignorado' : ''}`));
    if (guardado !== null && !post.esMio && post.status === 'published') {
      bloques.push({ ...link(`/p/${post.id}/ignorar`, 'Ignorar / dejar de ignorar'), solo: 'gemini' });
    }
    if (post.ignorado) continue;
    // Las líneas que empiezan con > (sin ser >>123) son citas, igual que en la web.
    for (const linea of sinSpoilers(post.body).replace(/\r\n?/g, '\n').split('\n')) {
      bloques.push(/^>(?!>\d)/.test(linea) ? { tipo: 'cita', texto: linea.replace(/^>\s?/, '') } : { tipo: 'usuario', texto: linea });
    }
    if (post.respuestas?.length) bloques.push(p(`Respuestas: ${post.respuestas.map((n) => `>>${n}`).join(' ')}`));
  }
  return bloques;
}

export function docGuardados({ siteName, hilos }) {
  const ignoradas = hilos.filter((h) => h.ignorado);
  return [
    ...encabezado(siteName),
    t(2, 'Guardados'),
    ...(hilos.length
      ? hilos.flatMap((h) => [
          ...(h === ignoradas[0] ? [avisoIgnorados(ignoradas.length, 'publicación ignorada', 'publicaciones ignoradas')] : []),
          link(`/h/${h.id}`, `${h.ignorado ? '[Ignorada] ' : ''}[${boardBySlug(h.board)?.nombre ?? h.board}] ${h.subject}`),
        ])
      : [p('No tenés publicaciones guardadas.')]),
  ];
}

export function docSecciones({ siteName, cantidades }) {
  return [
    ...encabezado(siteName), t(2, 'Secciones'),
    p('Pseudoanónimo y moderado: cada mensaje se revisa antes de publicarse.'),
    ...GRUPOS.flatMap(({ madre, hijas }) => [
      t(3, madre.slug === 'txt' ? 'El foro' : madre.nombre),
      ...[madre, ...hijas].flatMap((b) => [
        link(`/b/${b.slug}`, `${b.nombre} · /${b.codigo}/ · ${cantidades[b.slug] ?? 0} ${(cantidades[b.slug] ?? 0) === 1 ? 'publicación' : 'publicaciones'}`),
        p(b.descripcion),
      ]),
    ]),
    link('/top', 'Más comentadas'),
  ];
}

function ranking(hilos) {
  if (!hilos.length) return [p('No hay publicaciones con respuestas para estos filtros.')];
  const ignoradas = hilos.filter((h) => h.ignorado);
  return hilos.flatMap((h) => [
    ...(h === ignoradas[0] ? [avisoIgnorados(ignoradas.length, 'publicación ignorada', 'publicaciones ignoradas')] : []),
    link(`/h/${h.id}`, `${h.ignorado ? '[Ignorada] ' : ''}${h.subject} (${h.reply_count} ${h.reply_count === 1 ? 'respuesta' : 'respuestas'})`),
    p(`${boardBySlug(h.board)?.nombre ?? h.board} · ${fecha(h.created_at)} · ${h.archived ? 'archivada' : h.locked ? 'cerrada' : 'abierta'}`),
  ]);
}

export function docTop({ siteName, hilos, filtros, kilos = null }) {
  const opciones = (clave, valores) => valores.map(([valor, nombre]) => {
    const f = { ...filtros, [clave]: valor };
    const query = new URLSearchParams();
    if (f.estado !== 'todas') query.set('estado', f.estado);
    if (f.periodo !== 'siempre') query.set('periodo', f.periodo);
    if (f.seccion) query.set('seccion', f.seccion);
    return link(`/top${query.size ? `?${query}` : ''}`, `${filtros[clave] === valor ? '[Actual] ' : ''}${nombre}`);
  });
  return [
    ...encabezado(siteName), t(2, 'Más comentadas'),
    p(`Las ${LIMITS.topPorPagina} publicaciones con más respuestas, abiertas y archivadas.`),
    ...(kilos === null ? [] : [p(`Peso neto acumulado: ${kilosTexto(kilos)} (todo lo publicado en txt, a un kilo por millón de caracteres).`)]),
    t(3, 'Estado'), ...opciones('estado', [['todas', 'Todas'], ['abiertas', 'Abiertas'], ['archivadas', 'Archivadas']]),
    t(3, 'Período'), ...opciones('periodo', [['siempre', 'Siempre'], ['anio', 'Último año'], ['mes', 'Último mes'], ['semana', 'Última semana']]),
    t(3, 'Sección'), ...opciones('seccion', [['', 'Todas'], ...BOARDS.map((b) => [b.slug, b.nombre])]),
    t(3, 'Publicaciones'), ...ranking(hilos),
  ];
}

export function docEstadisticas({ siteName, hoy, total, desdeVisitas, estimados = [], series, periodo = '30' }) {
  // Lista pública explícita: nunca recorrer las claves de series, que en moderación incluyen datos privados.
  const metricas = [
    ['vistas', 'Visitas', false], ['visitantes', 'Visitantes', true],
    ['activos', 'Usuarios activos', true], ['publicaciones', 'Publicaciones', false],
    ['respuestas', 'Respuestas', false], ['nuevas', 'Cuentas nuevas', false],
  ];
  const numero = (n) => n.toLocaleString('es-AR');
  const valor = (k, n, dias) => `${numero(n)}${['vistas', 'visitantes'].includes(k) && dias.some((d) => estimados.includes(d.dia)) ? ' (estimado)' : ''}`;
  const dias = series.vistas.length;
  return [
    ...encabezado(siteName), t(2, 'Estadísticas'),
    t(3, 'Período'),
    ...[['30', '30 días'], ['60', '60 días'], ['90', '90 días'], ['siempre', 'Desde siempre']].map(([v, nombre]) =>
      link(`/estadisticas${v === '30' ? '' : `?periodo=${v}`}`, `${v === periodo ? '[Actual] ' : ''}${nombre}`)),
    p(`${periodo === 'siempre' ? 'Desde el principio' : `Últimos ${dias} días`}: ${series.vistas[0]?.dia ?? hoy} al ${hoy} (${dias} días). Fechas de Argentina (UTC−3).`),
    p(`Visitas contadas en el servidor, sin cookies ni IPs guardadas. ${desdeVisitas ? `Se miden desde el ${desdeVisitas}; antes de esa fecha no hay datos de visitas` : 'Todavía no hay datos de visitas medidas'}${estimados.length ? `, salvo los días estimados con los requests que registró Railway: ${estimados.join(', ')}` : ''}. Los ceros de días no medidos no indican ausencia de visitas.`),
    p('Usuarios activos = cuentas que entraron al sitio ese día; los días anteriores se reconstruyeron con inicios de sesión, mensajes y reportes.'),
    t(3, `Hoy · ${hoy}`),
    p(`Usuarios registrados: ${numero(total)}.`),
    ...metricas.map(([k, nombre]) => {
      const ultimo = series[k].slice(-1);
      return p(`${nombre} hoy: ${valor(k, ultimo[0]?.n ?? 0, ultimo)}.`);
    }),
    t(3, 'Resumen del período'),
    p('Visitantes y usuarios activos se muestran como promedio diario redondeado, no como personas distintas del período. Los promedios incluyen todos los días del período, también los días sin datos.'),
    ...metricas.map(([k, nombre, promedio]) => {
      const suma = series[k].reduce((a, d) => a + d.n, 0);
      return p(`${nombre}: ${promedio ? 'promedio diario' : 'acumulado'} ${valor(k, promedio ? Math.round(suma / (dias || 1)) : suma, series[k])}.`);
    }),
  ];
}

export function docNormas({ siteName }) {
  return [
    ...encabezado(siteName),
    t(2, 'Normas'),
    p('Un filtro automático revisa cada mensaje antes de publicarlo. Los mensajes reportados por varias personas se ocultan hasta que los mire un moderador.'),
    ...NORMAS.map((n, i) => p(`${i + 1}. ${n.titulo}. ${n.texto}`)),
    p('Quien no las respete puede ser suspendido. Abuso infantil, abuso sexual y violencia explícita: suspensión inmediata.'),
  ];
}

// Cómo leer txt sin HTML (/texto). Es la página que explica la versión texto: tiene que tener la suya.
export function docTexto({ siteName, baseUrl, gemini }) {
  return [
    ...encabezado(siteName),
    t(2, 'Versión texto'),
    p('Todo txt se puede leer como texto puro, sin diseño: sirve para la terminal, conexiones lentas, lectores de pantalla o simplemente para leer tranquilo.'),
    t(3, 'En el navegador'),
    p('Agregá .txt al final de la dirección:'),
    link('/', 'Portada'),
    link('/b/cultura', 'Una sección'),
    p(`Una publicación: ${baseUrl}/h/NÚMERO.txt`),
    link('/normas', 'Normas'),
    link('/estadisticas', 'Estadísticas públicas (30, 60, 90 días o desde siempre; sin gráficos)'),
    t(3, 'En la terminal'),
    p('Con curl, wget o httpie, las direcciones de siempre responden en texto:'),
    ...[`curl ${baseUrl}`, `curl ${baseUrl}/b/juegos`, `curl ${baseUrl}/h/1 | less`].map((c) => ({ tipo: 'cita', texto: c })),
    p('Poné la dirección con https:// adelante (o usá curl -L): sin eso, curl se queda en la redirección a https y no muestra nada.'),
    ...(gemini ? [t(3, 'En Gemini'), p(`txt también es una cápsula de Gemini: ${gemini}. Desde ahí también se puede publicar y responder con un certificado vinculado a tu cuenta.`)] : []),
    p('La versión texto es para leer. Para publicar o responder se usa la web. Los spoilers aparecen como [spoiler: leelo en la web].'),
  ];
}

// Una dirección .txt que no existe: en texto, y con lo que sí se puede leer así.
export function docSinTexto({ siteName }) {
  return [
    ...encabezado(siteName),
    t(2, 'Esta página no tiene versión texto'),
    p('La versión texto está para las páginas de lectura: la portada, el índice de secciones, las más comentadas, cada sección y su archivo, cada publicación, las estadísticas públicas (sin gráficos), las normas y esta explicación.'),
    link('/texto', 'Cómo leer txt en texto'),
  ];
}

// --- Traductores --------------------------------------------------------------------------

// Corta en líneas de hasta `ancho` columnas sin partir palabras (las muy largas, como una URL,
// quedan enteras). La terminal no hace esto sola con texto plano.
function envolver(texto, ancho, sangria = '') {
  if (!texto) return [sangria.trimEnd()];
  const lineas = [];
  let actual = '';
  for (const palabra of texto.split(/ +/)) {
    if (actual && (actual + ' ' + palabra).length > ancho - sangria.length) {
      lineas.push(sangria + actual);
      actual = palabra;
    } else actual = actual ? `${actual} ${palabra}` : palabra;
  }
  lineas.push(sangria + actual);
  return lineas;
}

// Ruta lógica → dirección de la versión .txt (el .txt va antes de la query).
export function rutaTxt(ruta) {
  const [camino, query] = ruta.split('?');
  const base = camino === '/' ? '/index' : camino;
  return `${base}.txt${query ? `?${query}` : ''}`;
}

// Controles y caracteres de formato fuera (salvo \n y \t): en texto plano, un U+009B se lee en
// algunas terminales como secuencia de escape (auditoría 2026-09-25). Cubre también lo ya guardado.
const limpio = (s) => String(s ?? '').replace(/(?![\n\t])[\p{Cc}\p{Cf}]/gu, '');
const limpiarBloque = (b) => ({ ...b, texto: limpio(b.texto), items: b.items?.map((i) => ({ ...i, texto: limpio(i.texto) })) });

export function aTexto(bloques, { baseUrl, ancho = 78 }) {
  const salida = [];
  for (const b of bloques.filter((b) => b.solo !== 'gemini').map(limpiarBloque)) {
    if (b.tipo === 'titulo') {
      const texto = b.nivel === 1 ? b.texto.toUpperCase() : b.texto;
      salida.push('', texto, (b.nivel === 3 ? '-' : '=').repeat(Math.min(ancho, texto.length)));
    } else if (b.tipo === 'parrafo') salida.push(...envolver(b.texto, ancho));
    // El texto de la gente va con sangría: así no puede imitar un encabezado ni un separador.
    else if (b.tipo === 'usuario') salida.push(...envolver(b.texto, ancho, '  '));
    else if (b.tipo === 'cita') salida.push(...envolver(b.texto, ancho, '  > '));
    else if (b.tipo === 'link') salida.push(...envolver(b.texto, ancho), `  → ${baseUrl}${b.web ? b.ruta : rutaTxt(b.ruta)}`);
    else if (b.tipo === 'menu') {
      const col = Math.max(...b.items.map((i) => i.texto.length)) + 2;
      salida.push('', ...b.items.map((i) => `  ${i.texto.padEnd(col)}${baseUrl}${i.web ? i.ruta : rutaTxt(i.ruta)}`));
    } else if (b.tipo === 'detalle') salida.push(...envolver(b.texto, ancho, '  '), '');
    else if (b.tipo === 'separador') salida.push('', '·'.repeat(ancho));
  }
  return `${salida.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// Gemtext (el formato de Gemini): una línea por elemento; los links van solos en su línea con =>.
// Los enlaces internos quedan como rutas de la cápsula; los que solo existen en la web, con https.
export function aGemtext(bloques, { baseUrl }) {
  const salida = [];
  const destino = (l) => (l.web ? `${baseUrl}${l.ruta}` : l.ruta);
  for (const b of bloques.filter((b) => b.solo !== 'texto').map(limpiarBloque)) {
    if (b.tipo === 'titulo') salida.push('', `${'#'.repeat(b.nivel)} ${b.texto}`);
    else if (b.tipo === 'parrafo' || b.tipo === 'detalle') salida.push(b.texto);
    else if (b.tipo === 'cita') salida.push(`> ${b.texto}`);
    // Una línea de la gente que empieza como sintaxis de gemtext se neutraliza con un espacio: si no,
    // "=> gemini://…" sería un link, "###" un encabezado falso y "```" se tragaría el resto.
    else if (b.tipo === 'usuario') salida.push(/^(=>|#|\*|```|>)/.test(b.texto) ? ` ${b.texto}` : b.texto);
    else if (b.tipo === 'link') salida.push(`=> ${destino(b)} ${b.texto}`);
    else if (b.tipo === 'menu') salida.push('', ...b.items.map((i) => `=> ${destino(i)} ${i.texto}`));
    else if (b.tipo === 'separador') salida.push('');
  }
  return `${salida.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
