import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { completarAutores, openDb } from '../src/db.js';
import { createApp, limpiarTexto } from '../src/app.js';
import { formatear } from '../src/format.js';
import { crearModerador } from '../src/moderation.js';

// Los menús de cuenta tienen el link a /ignorados (2026-10-31): las comprobaciones de "nada ignorado" no lo cuentan.
const sinMenu = (h) => h.replaceAll('href="/ignorados">Ignorados', '');

// Google falso: el "code" con el que vuelve el login es el nombre de la persona.
const googleFalso = {
  urlAutorizacion: ({ state }) => `https://google.test/auth?state=${state}`,
  canjearCodigo: async ({ code }) => ({ sub: `sub-${code}`, email: `${code}@gmail.com` }),
};

async function montar({ google = googleFalso, sombra = null, production = false, alcanceKey = null, notas421 } = {}) {
  const db = openDb(':memory:');
  const reloj = { t: 1_800_000_000_000 };
  const filtro = { decision: 'approve' };
  const moderar = async () => ({
    decision: filtro.decision,
    rule: filtro.decision === 'reject' ? 'respeto' : 'ninguna',
    reason: filtro.decision === 'reject' ? 'Tu mensaje ataca a otra persona.' : '',
    model: 'falso',
    input_tokens: 1,
    output_tokens: 1,
    grave: filtro.grave ?? 'ninguna',
  });
  const app = createApp({
    db,
    moderar,
    google,
    loginDePrueba: !google,
    secret: 'secreto-de-prueba',
    baseUrl: 'http://prueba',
    siteName: 'prueba',
    adminEmails: ['mod@gmail.com'],
    now: () => reloj.t,
    sombra,
    geminiUrl: 'gemini://prueba',
    production,
    alcanceKey,
    notas421,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const pedir = (ruta, { sesion, datos, cookie } = {}) =>
    fetch(base + ruta, {
      method: datos ? 'POST' : 'GET',
      headers: sesion || cookie ? { cookie: sesion?.cookie ?? cookie } : {},
      body: datos ? new URLSearchParams({ ...(sesion ? { _csrf: sesion.csrf } : {}), ...datos }) : undefined,
      redirect: 'manual',
    });
  const texto = async (ruta, sesion) => (await pedir(ruta, { sesion })).text();

  async function leerSesion(respuesta) {
    const cookie = respuesta.headers
      .getSetCookie()
      .find((c) => c.startsWith('sid='))
      .split(';')[0];
    const home = await (await pedir('/', { cookie })).text();
    return { cookie, csrf: home.match(/name="_csrf" value="([^"]+)"/)[1] };
  }

  async function inicioGoogle() {
    const r = await pedir('/auth/google');
    assert.equal(r.status, 302);
    return {
      oauth: r.headers.getSetCookie()[0].split(';')[0],
      state: new URL(r.headers.get('location')).searchParams.get('state'),
    };
  }

  async function entrar(nombre) {
    const { oauth, state } = await inicioGoogle();
    const r = await pedir(`/auth/google/callback?code=${nombre}&state=${state}`, { cookie: oauth });
    assert.equal(r.status, 303);
    return leerSesion(r);
  }

  return {
    db,
    filtro,
    pedir,
    texto,
    entrar,
    inicioGoogle,
    leerSesion,
    avanzar: (seg) => (reloj.t += seg * 1000),
    base,
    documento: app.locals.documento,
    gemini: app.locals.gemini,
    cerrar: () => server.close(),
  };
}

test('formatear escapa todo y agrega solo las marcas propias', () => {
  const h = formatear('<script>alert(1)</script>\n>cita\n>>5 y >>9\n[spoiler]final[/spoiler]', {
    idsLocales: new Set([5]),
  });
  assert.ok(!h.includes('<script>'));
  assert.ok(h.includes('&lt;script&gt;'));
  assert.ok(h.includes('<span class="verde">&gt;cita</span>'));
  assert.ok(h.includes('<a class="cita" href="#p5">&gt;&gt;5</a>'));
  assert.ok(h.includes('<a class="cita" href="/p/9">&gt;&gt;9</a>'));
  assert.ok(!h.includes('<span class="verde"><a'), 'una línea que empieza con >>N no es cita verde');
  assert.ok(h.includes('<span class="spoiler" tabindex="0">final</span>'));
});

test('limpiarTexto saca caracteres invisibles y conserva espacios y signos', () => {
  const anchoCero = String.fromCharCode(0x200b);
  const invertir = String.fromCharCode(0x202e);
  const entrada = `hola${anchoCero} mundo${invertir}, ¿qué tal?\n\n\n\nchau  `;
  assert.equal(limpiarTexto(entrada), 'hola mundo, ¿qué tal?\n\nchau');
});

test('entrar con Google guarda solo el identificador, nunca el correo', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  await s.entrar('ana');
  assert.deepEqual(s.db.prepare('SELECT identidad FROM users').all(), [{ identidad: 'google:sub-ana' }]);
  const columnas = s.db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert.ok(!columnas.includes('email'));
});

test('una cuenta que sale de la lista de admins deja de ser admin al volver a entrar', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  await s.entrar('ana');
  s.db.prepare("UPDATE users SET role = 'admin' WHERE identidad = 'google:sub-ana'").run();
  const ana = await s.entrar('ana');
  assert.equal(s.db.prepare("SELECT role FROM users WHERE identidad = 'google:sub-ana'").get().role, 'user');
  assert.notEqual((await s.pedir('/mod', { sesion: ana })).status, 200);
});

test('el login con Google rechaza un state que no coincide', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const { oauth } = await s.inicioGoogle();
  assert.equal((await s.pedir('/auth/google/callback?code=ana&state=otro', { cookie: oauth })).status, 400);
  assert.equal((await s.pedir('/auth/google/callback?code=ana&state=otro')).status, 400);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('el acceso de prueba solo existe cuando no hay Google', async (t) => {
  const conGoogle = await montar();
  t.after(conGoogle.cerrar);
  assert.equal((await conGoogle.pedir('/entrar/prueba', { datos: { nombre: 'x' } })).status, 404);

  const sinGoogle = await montar({ google: null });
  t.after(sinGoogle.cerrar);
  assert.equal((await sinGoogle.pedir('/auth/google')).status, 404);
  const r = await sinGoogle.pedir('/entrar/prueba', { datos: { nombre: 'Juan', admin: '1' } });
  assert.equal(r.status, 303);
  const juan = await sinGoogle.leerSesion(r);
  assert.equal((await sinGoogle.pedir('/mod', { sesion: juan })).status, 200);
});

test('publicar un hilo aprobado y verlo sin HTML inyectado', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');

  const r = await s.pedir('/b/cultura/hilo', {
    sesion: ana,
    datos: { asunto: 'Libros <b>raros</b>', cuerpo: 'Recomienden <script>alert(1)</script>' },
  });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/h/1');

  const respuesta = await s.pedir('/h/1');
  assert.match(respuesta.headers.get('content-security-policy'), /default-src 'self'; script-src 'self';/);
  const hilo = await respuesta.text();
  assert.ok(hilo.includes('Libros &lt;b&gt;raros&lt;/b&gt;'));
  assert.ok(!hilo.includes('<script>alert'));
  assert.ok(hilo.includes('Pseudoanónimo'));
  assert.ok((await s.texto('/b/cultura')).includes('/h/1'));
  assert.ok((await s.texto('/')).includes('/h/1'), 'la portada muestra los hilos');
});

test('abrir un hilo desde la portada exige elegir tablón', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');

  const sinTablon = await s.pedir('/hilo', { sesion: ana, datos: { asunto: 'Sin tablón', cuerpo: 'hola' } });
  assert.equal(sinTablon.status, 422);
  assert.ok((await sinTablon.text()).includes('Elegí en qué tablón'));

  const r = await s.pedir('/hilo', { sesion: ana, datos: { tablon: 'juegos', asunto: 'Con tablón', cuerpo: 'hola' } });
  assert.equal(r.status, 303);
  assert.equal(s.db.prepare('SELECT board FROM threads WHERE id = 1').get().board, 'juegos');
});

test('el listado muestra las últimas respuestas y cuántas se omitieron', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Largo', cuerpo: 'inicio' } });
  for (const cuerpo of ['r-uno', 'r-dos', 'r-tres', 'r-cuatro', 'r-cinco']) {
    s.avanzar(31);
    await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo } });
  }

  const portada = await s.texto('/?vista=lista');
  assert.ok(portada.includes('2 respuestas omitidas'));
  for (const visible of ['inicio', 'r-tres', 'r-cuatro', 'r-cinco']) assert.ok(portada.includes(visible), visible);
  for (const oculta of ['r-uno', 'r-dos']) assert.ok(!portada.includes(oculta), oculta);
  assert.ok((await s.texto('/h/1')).includes('r-uno'), 'el hilo completo tiene todo');
});

test('el catálogo es la vista por defecto, tapa spoilers y solo enlaza el asunto', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', {
    sesion: ana,
    datos: { asunto: 'Final de la serie', cuerpo: '>>99 decía que [spoiler]muere el protagonista[/spoiler] y era mentira' },
  });

  const portada = await s.texto('/');
  assert.ok(portada.includes('class="catalogo"'));
  assert.ok(portada.includes('R: 0'));
  assert.ok(!portada.includes('muere el protagonista'), 'el spoiler no aparece en la ficha');
  const ficha = portada.slice(portada.indexOf('class="ficha"'), portada.indexOf('</article>', portada.indexOf('class="ficha"')));
  assert.equal((ficha.match(/<a /g) || []).length, 1, 'solo el asunto es link');
  assert.ok(ficha.includes('<a class="ficha-asunto" href="/h/1"><strong>Final de la serie</strong></a>'));
  assert.ok((await s.texto('/b/cultura')).includes('class="catalogo"'));
});

test('un POST sin token CSRF válido se rechaza', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { _csrf: 'falso', asunto: 'a', cuerpo: 'b' } });
  assert.equal(r.status, 403);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 0);
});

test('un rechazo no publica, no explica el motivo y devuelve el texto', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  s.filtro.decision = 'reject';

  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Asunto rechazado', cuerpo: 'texto original' } });
  assert.equal(r.status, 422);
  const pagina = await r.text();
  assert.ok(pagina.includes('Tu mensaje fue a moderación.'));
  assert.ok(!pagina.includes('Tu mensaje ataca a otra persona.'));
  assert.ok(pagina.includes('>texto original</textarea>'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM threads').get().n, 0);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM rechazos').get().n, 1);
});

test('en revisión solo lo ve el autor hasta que un mod lo aprueba', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  s.filtro.decision = 'queue';

  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Dudoso', cuerpo: 'algo ambiguo' } });
  assert.equal(r.headers.get('location'), '/h/1?aviso=cola');
  assert.equal((await s.pedir('/h/1')).status, 404);
  assert.ok((await s.texto('/h/1', ana)).includes('En revisión'));

  const mod = await s.entrar('mod');
  const panel = await s.texto('/mod', mod);
  assert.ok(panel.includes('Dudoso'));
  assert.ok(panel.includes('href="/h/1#p1"'), 'el enlace de la cola abre el mensaje dentro de su publicación');
  assert.equal((await s.pedir('/mod', { sesion: ana })).status, 404, 'un usuario común no ve /mod');
  assert.equal((await s.pedir('/mod/p/1/aprobar', { sesion: ana, datos: {} })).status, 404, 'ni puede moderar');

  assert.equal((await s.pedir('/mod/p/1/aprobar', { sesion: mod, datos: {} })).status, 303);
  const publico = await s.pedir('/h/1');
  assert.equal(publico.status, 200);
  assert.ok(!(await publico.text()).includes('En revisión'));
});

test('límite de frecuencia, y sage responde sin subir el hilo', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const orden = async () => {
    const h = await s.texto('/b/cultura');
    return h.indexOf('/h/1') < h.indexOf('/h/2') ? [1, 2] : [2, 1];
  };

  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Hilo uno', cuerpo: 'primero' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Hilo dos', cuerpo: 'segundo' } });
  assert.deepEqual(await orden(), [2, 1]);

  s.avanzar(1);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta con sage', sage: '1' } });
  assert.deepEqual(await orden(), [2, 1], 'sage no sube el hilo');

  const apurada = await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'otra enseguida' } });
  assert.equal(apurada.status, 429);
  assert.ok((await apurada.text()).includes('Esperá'));

  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta normal' } });
  assert.deepEqual(await orden(), [1, 2], 'una respuesta normal sí lo sube');
});

test('tres reportes ocultan el post hasta que lo revise un mod', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta-a-ocultar' } });

  const reportantes = [];
  for (const nombre of ['c1', 'c2', 'c3']) reportantes.push(await s.entrar(nombre));
  // Cuentas recién creadas: reportan, pero no alcanzan para ocultar.
  for (const u of reportantes) await s.pedir('/p/2/reportar', { sesion: u, datos: { motivo: 'respeto' } });
  assert.ok((await s.texto('/h/1')).includes('respuesta-a-ocultar'));
  // Con más de un día, los mismos reportes sí ocultan.
  s.avanzar(86_401);
  const c4 = await s.entrar('c4');
  s.db.prepare("UPDATE reports SET created_at = created_at").run();
  await s.pedir('/p/2/reportar', { sesion: c4, datos: { motivo: 'respeto' } });
  assert.ok(!(await s.texto('/h/1')).includes('respuesta-a-ocultar'));
  const mod = await s.entrar('mod');
  assert.ok((await s.texto('/mod', mod)).includes('respuesta-a-ocultar'));
});

test('uno o dos reportes no alcanzan para ocultar un post', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'sigue-visible' } });
  const reportantes = [await s.entrar('c1'), await s.entrar('c2')];
  s.avanzar(86_401);
  for (const u of reportantes) {
    await s.pedir('/p/1/reportar', { sesion: u, datos: { motivo: 'respeto' } });
    assert.ok((await s.texto('/h/1')).includes('sigue-visible'));
  }
});

test('reportar: cada mensaje lleva un link y el formulario está en su propia página', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'una respuesta' } });

  // En la publicación, un link por mensaje y ningún formulario de reporte.
  const hilo = await s.texto('/h/1', ana);
  assert.ok(hilo.includes('<a class="reportar" href="/p/2/reportar" rel="nofollow">Reportar</a>'));
  assert.ok(!hilo.includes('name="motivo"') && !hilo.includes('<details class="reportar"'));

  const pagina = await s.texto('/p/2/reportar', ana);
  assert.ok(pagina.includes('action="/p/2/reportar"') && pagina.includes('<option value="respeto">'));
  assert.ok(pagina.includes('una respuesta') && pagina.includes('href="/h/1#p2"') && pagina.includes('noindex'));

  assert.equal((await s.pedir('/p/2/reportar')).headers.get('location'), '/entrar');
  assert.equal((await s.pedir('/p/2/reportar', { sesion: bea })).headers.get('location'), '/h/1#p2', 'el propio mensaje no se reporta');
  assert.equal((await s.pedir('/p/99/reportar', { sesion: ana })).status, 404);

  // El envío sigue igual: vuelve al mensaje con el aviso.
  const r = await s.pedir('/p/2/reportar', { sesion: ana, datos: { motivo: 'spam' } });
  assert.equal(r.headers.get('location'), '/h/1?aviso=reportado#p2');
});

test('filtro: si no responde, el mensaje va a revisión; un caso de tolerancia cero se rechaza aunque el filtro diga aprobar', async (t) => {
  t.mock.method(console, 'error', () => {});
  const moderar = (parse) => crearModerador({ siteName: 'prueba', client: { messages: { parse } } });
  const datos = { tablon: 'Cultura', asunto: 'a', cuerpo: 'b', esHilo: true };
  const caido = moderar(async () => { throw new Error('API caída'); });
  assert.equal((await caido(datos)).decision, 'queue', 'sin respuesta del filtro no se publica');
  const contradictorio = moderar(async () => ({ usage: {}, parsed_output: { decision: 'approve', grave: 'menores' } }));
  assert.equal((await contradictorio(datos)).decision, 'reject', 'tolerancia cero gana sobre aprobar');
});

test('la página de privacidad existe y no promete guardar el correo', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const texto = await s.texto('/privacidad');
  assert.ok(texto.includes('Ley Nº 25.326'));
  assert.ok(texto.includes('no lo guardamos'));
  assert.ok((await s.texto('/entrar')).includes('href="/privacidad"'));
});

test('borrar la cuenta vacía los mensajes y borra las publicaciones que abrió, con sus respuestas', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Asunto-de-ana', cuerpo: 'texto-de-ana' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta-de-bea' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Asunto-de-bea', cuerpo: 'texto-de-bea' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: ana, datos: { cuerpo: 'respuesta-de-ana' } });

  const r = await s.pedir('/cuenta/borrar', { sesion: ana, datos: { confirmar: '1' } });
  assert.equal(r.status, 303);
  assert.equal((await s.pedir('/h/1')).status, 404, 'la publicación que abrió se va entera');
  assert.ok(!(await s.texto('/b/cultura')).includes('Asunto-de-ana'));
  const ajena = await s.texto('/h/2');
  assert.ok(ajena.includes('texto-de-bea') && !ajena.includes('respuesta-de-ana'));
  assert.ok(ajena.includes('Eliminado por su autor'));
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM users WHERE identidad LIKE '%ana%'").get().n, 0);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM users WHERE identidad LIKE 'borrada:%'").get().n, 1);
  // La sesión vieja ya no sirve.
  assert.equal((await s.pedir('/cuenta', { sesion: ana })).status, 303);
});

test('una publicación sin respuestas se oculta al borrar la cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Sola', cuerpo: 'sin-respuestas' } });
  await s.pedir('/cuenta/borrar', { sesion: ana, datos: { confirmar: '1' } });
  assert.ok(!(await s.texto('/')).includes('Sola'));
});

test('borrar la cuenta exige confirmar', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const r = await s.pedir('/cuenta/borrar', { sesion: ana, datos: {} });
  assert.equal(r.status, 422);
});

test('la página de términos existe', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  assert.ok((await s.texto('/terminos')).includes('Términos de uso'));
});

test('SEO: metas, canonical, noindex donde corresponde, sitemap y datos de foro', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Libros </script> raros', cuerpo: 'Recomienden ciencia ficción argentina' } });

  const portada = await s.texto('/');
  assert.ok(portada.includes('<meta name="description"'));
  assert.ok(portada.includes('rel="canonical" href="http://localhost/"') || portada.includes('rel="canonical"'));
  assert.ok(!portada.includes('noindex'));
  assert.ok((await s.texto('/?vista=lista')).includes('noindex'));
  assert.ok((await s.texto('/entrar')).includes('noindex'));

  const hilo = await s.texto('/h/1');
  assert.ok(hilo.includes('content="Recomienden ciencia ficción argentina"'));
  assert.ok(hilo.includes('"@type":"DiscussionForumPosting"'));
  // El asunto con </script> no puede cerrar el bloque JSON-LD.
  const ld = hilo.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(ld).headline, 'Libros </script> raros');

  const mapa = await s.texto('/sitemap.xml');
  assert.ok(mapa.includes('/h/1</loc>') && mapa.includes('/b/cultura</loc>'));
  assert.ok((await s.texto('/robots.txt')).includes('Sitemap:'));
});

test('citas: la publicación carga citas.js y los >>N siguen siendo links a #pN', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: '>>1\nte contesto' } });
  const hilo = await s.texto('/h/1');
  assert.match(hilo, /<script src="\/static\/citas\.js\?v=[0-9a-f]+" defer><\/script>/);
  // Sin JavaScript todo sigue funcionando: la cita y la respuesta entrante son links al mensaje.
  assert.ok(hilo.includes('<a class="cita" href="#p1">&gt;&gt;1</a>') && hilo.includes('<a href="#p2">&gt;&gt;2</a>'));
  assert.ok(!(await s.texto('/')).includes('citas.js'), 'solo en las publicaciones');
});

test('fechas: corta a la vista, completa al pasar el mouse y en datetime', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  // El reloj de prueba arranca en 1.800.000.000.000 ms: 15/1/2027 08:00 UTC, 5:00 en Buenos Aires.
  // Según la versión de ICU, "a. m." lleva un espacio duro (U+00A0 o U+202F): se normaliza.
  const hilo = (await s.texto('/h/1')).replace(/[\u00a0\u202f]/g, ' ');
  assert.ok(hilo.includes('<time datetime="2027-01-15T08:00:00.000Z" title="viernes, 15 de enero de 2027, 5:00 a. m.">15/1/27, 5:00 a. m.</time>'));
  assert.ok(!hilo.includes('<time>'), 'ninguna fecha sin datetime');
});

test('responder a un post: cita precargada, respuestas entrantes y marca propia', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'primera respuesta' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: '>>2\nte contesto a vos' } });

  const conCita = await s.texto('/h/1?cita=2', bea);
  assert.ok(conCita.includes('>&gt;&gt;2\n</textarea>') || conCita.includes('&gt;&gt;2\n</textarea>'));
  assert.ok(conCita.includes('href="?cita=2#responder"'));
  // El campo queda marcado: formularios.js suma el >>N al borrador que había en vez de pisarlo.
  assert.ok(conCita.includes(' data-cita="2">&gt;&gt;2\n</textarea>'));
  assert.ok(!(await s.texto('/h/1', bea)).includes('data-cita'));
  assert.ok(!(await s.texto('/h/1?cita=99', bea)).includes('data-cita'), 'un número que no es de la publicación no se cita');

  const hilo = await s.texto('/h/1', bea);
  assert.ok(hilo.includes('Respuestas: <a href="#p3">&gt;&gt;3</a>'));
  // bea ve "(vos)" solo en su mensaje; sin sesión no aparece.
  assert.equal(hilo.split('marca-vos').length - 1, 1);
  assert.ok(!(await s.texto('/h/1')).includes('marca-vos'));

  const participaste = await s.texto('/respuestas', ana);
  assert.ok(participaste.includes('href="/h/1">Tema</a>'));
});

test('la página de formato muestra cada código escrito y renderizado', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const p = await s.texto('/formato');
  assert.ok(p.includes('<span class="spoiler"'));
  assert.ok(p.includes('<a class="cita" href="#p34">'));
  assert.ok(p.includes('<span class="verde">'));
  assert.ok((await s.texto('/sitemap.xml')).includes('/formato</loc>'));
});

test('notificaciones: comentario al OP, respuesta por cita, nunca a uno mismo, se marcan leídas', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'me comento a mí misma' } });
  assert.ok(!(await s.texto('/', ana)).includes('class="badge"'));

  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'comentario de bea' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: '>>3\nte cito, bea' } });

  assert.ok((await s.texto('/', ana)).includes('<span class="badge">1</span>'));
  assert.ok((await s.texto('/', bea)).includes('<span class="badge">1</span>'));
  const pagina = await s.texto('/respuestas', bea);
  assert.ok(pagina.includes('te respondió') && pagina.includes('te cito, bea'));
  assert.ok(!(await s.texto('/', bea)).includes('class="badge"'));
});

test('el título de la pestaña muestra cuántas respuestas quedan sin leer', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  assert.ok((await s.texto('/', ana)).includes('<title>prueba · foro de texto de 421</title>'));
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'primera' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'segunda' } });

  const portada = await s.texto('/', ana);
  assert.ok(portada.includes('<title>(2) prueba · foro de texto de 421</title>'));
  assert.ok(portada.includes('<meta property="og:title" content="prueba · foro de texto de 421">'));
  assert.ok((await s.texto('/h/1', ana)).includes('<title>(2) Tema · prueba</title>'));
  await s.texto('/respuestas', ana);
  assert.ok((await s.texto('/', ana)).includes('<title>prueba · foro de texto de 421</title>'));
  assert.ok(!(await s.texto('/', bea)).includes('<title>(2)'));
});

test('actualización en vivo: /h/:id/nuevos trae solo lo posterior y respeta la visibilidad', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  const pagina = await s.texto('/h/1');
  assert.ok(pagina.includes('data-hilo="1" data-ultimo="1"') && pagina.includes('/static/vivo.js?v='));

  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'algo nuevo' } });
  const r = JSON.parse(await s.texto('/h/1/nuevos?desde=1'));
  assert.equal(r.ultimo, 2);
  assert.ok(r.html.includes('algo nuevo') && !r.html.includes('arranque'));
  assert.equal(JSON.parse(await s.texto('/h/1/nuevos?desde=2')).html.trim(), '');
  assert.equal((await s.pedir('/h/99/nuevos?desde=0')).status, 404);
});

test('estáticos: con hash se guardan un año sin volver a preguntar; sin hash, un día', async (t) => {
  const s = await montar({ production: true });
  t.after(s.cerrar);
  const css = (await s.texto('/normas')).match(/\/static\/style\.css\?v=[0-9a-f]+/)[0];
  const cache = async (ruta) => (await s.pedir(ruta)).headers.get('cache-control');
  assert.equal(await cache(css), 'public, max-age=31536000, immutable');
  assert.equal(await cache('/static/favicon.svg'), 'public, max-age=86400');
  const noExiste = await s.pedir('/static/no-existe.css?v=abc');
  assert.equal(noExiste.status, 404);
  assert.ok(!(noExiste.headers.get('cache-control') ?? '').includes('immutable'), 'un 404 no se guarda un año');
  const dev = await montar();
  t.after(dev.cerrar);
  assert.equal((await dev.pedir(css)).headers.get('cache-control'), 'public, max-age=0');
});

test('tema claro/oscuro por cookie, sin JavaScript', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const auto = await s.texto('/normas');
  assert.ok(auto.includes('<html lang="es">') && auto.includes('prefers-color-scheme: light'));
  assert.ok(auto.includes('class="boton-tema menu-cab"') && !auto.includes('Usar el tema del sistema'));

  const r = await s.pedir('/tema?t=claro&volver=%2Fnormas');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/normas');
  const cookie = r.headers.getSetCookie()[0].split(';')[0];
  const claro = await (await s.pedir('/normas', { cookie })).text();
  assert.ok(claro.includes('data-tema="claro"'));

  assert.equal((await s.pedir('/tema?t=oscuro&volver=//evil.com')).headers.get('location'), '/');
});

test('temas descanso y monocromo desde Mi cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const cuenta = await s.texto('/cuenta', ana);
  assert.ok(cuenta.includes('href="/tema?t=descanso&amp;volver=%2Fcuenta"') && cuenta.includes('href="/tema?t=monocromo&amp;volver=%2Fcuenta"'));
  for (const [tema, fondo] of [['descanso', '#191a1d'], ['monocromo', '#161616']]) {
    const cookie = (await s.pedir(`/tema?t=${tema}&volver=%2Fcuenta`)).headers.getSetCookie()[0].split(';')[0];
    const pagina = await (await s.pedir('/normas', { cookie })).text();
    assert.ok(pagina.includes(`data-tema="${tema}"`) && pagina.includes(`content="${fondo}"`));
  }
});

test('tema: el script que lo cambia sin recargar va en todas las páginas y el botón sigue siendo un link', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const pagina = await s.texto('/normas');
  const src = pagina.match(/<script src="(\/static\/tema\.js\?v=[0-9a-f]+)" data-colores="([^"]+)" defer><\/script>/)?.[1];
  assert.ok(src, 'falta tema.js en la página');
  // El script conoce todos los temas (si no, elegir uno nuevo borraba la cookie).
  const colores = JSON.parse(pagina.match(/data-colores="([^"]+)"/)[1].replace(/&quot;/g, '"'));
  assert.deepEqual(Object.keys(colores).sort(), ['claro', 'descanso', 'monocromo', 'oscuro']);
  const ana = await s.entrar('ana');
  const cuenta = await s.texto('/cuenta', ana);
  assert.ok(/href="\/tema\?t=auto[^"]*"[^>]*aria-current="true"/.test(cuenta), 'sin cookie, "sistema" es la opción marcada');
  // El desplegable de la barra ofrece todos los temas y "sistema", y marca el que está en uso.
  for (const t of ['auto', 'claro', 'oscuro', 'descanso', 'monocromo']) assert.ok(pagina.includes(`href="/tema?t=${t}&amp;volver=`), t);
  assert.match(pagina, /class="boton-tema menu-cab"[\s\S]*href="\/tema\?t=auto[^"]*" rel="nofollow" aria-current="true"/);
  const conDescanso = await s.texto('/normas', { cookie: 'tema=descanso' });
  assert.match(conDescanso, /href="\/tema\?t=descanso[^"]*" rel="nofollow" aria-current="true"/);
  const js = await s.pedir(src);
  assert.equal(js.status, 200);
  assert.ok((await js.text()).includes("a[href^=\"/tema?\"]"));
});

test('vista lista o catálogo por cookie, y el parámetro le gana', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Largo', cuerpo: 'inicio' } });

  const sinCookie = await s.texto('/');
  assert.ok(sinCookie.includes('class="catalogo"'), 'sin cookie manda el catálogo');
  assert.ok(sinCookie.includes('href="/vista?v=lista&amp;volver=%2F"'), 'el selector lleva a /vista');

  const puesta = (r) => r.headers.getSetCookie().find((c) => c.startsWith('vista='));
  const r = await s.pedir('/vista?v=lista&volver=%2F');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/');
  const cookie = puesta(r).split(';')[0];
  assert.equal(cookie, 'vista=lista');

  // La elección se mantiene sin ?vista= en la URL, también en un tablón.
  for (const [ruta, volver] of [['/', '%2F'], ['/b/cultura', '%2Fb%2Fcultura']]) {
    const pagina = await (await s.pedir(ruta, { cookie })).text();
    assert.ok(pagina.includes('class="hilo-resumen"'), `${ruta} en lista`);
    assert.ok(!pagina.includes('class="catalogo"'), `${ruta} sin catálogo`);
    assert.ok(pagina.includes(`href="/vista?v=catalogo&amp;volver=${volver}"`), `${ruta} vuelve a su propia ruta`);
  }

  // El parámetro gana, pero no guarda nada: un link compartido se ve como lo mandaron y la
  // preferencia de quien lo abre queda como estaba.
  assert.ok((await (await s.pedir('/?vista=catalogo', { cookie })).text()).includes('class="catalogo"'));
  assert.ok((await (await s.pedir('/', { cookie })).text()).includes('class="hilo-resumen"'), 'el parámetro no pisó la cookie');

  // Volver al catálogo también se guarda: no es lo mismo que no haber elegido nunca.
  const vuelta = puesta(await s.pedir('/vista?v=catalogo&volver=%2F')).split(';')[0];
  assert.equal(vuelta, 'vista=catalogo');
  assert.ok((await (await s.pedir('/', { cookie: vuelta })).text()).includes('class="catalogo"'));

  // Un valor fuera de la lista borra la cookie, y el volver sigue siendo solo del propio sitio.
  assert.ok(puesta(await s.pedir('/vista?v=zzz&volver=%2F')).startsWith('vista=;'));
  for (const malo of ['//evil.com', '/\\evil.com', 'https://evil.com', '/\tevil']) {
    assert.equal((await s.pedir(`/vista?v=lista&volver=${encodeURIComponent(malo)}`)).headers.get('location'), '/', malo);
  }
});

test('vista: la cookie es httpOnly y la elección se ve en Mi cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  // A diferencia de `tema`, ningún script del cliente la toca.
  const puesta = (r) => r.headers.getSetCookie().find((c) => c.startsWith('vista='));
  assert.match(puesta(await s.pedir('/vista?v=lista&volver=%2F')), /httponly/i);

  const ana = await s.entrar('ana');
  const sinElegir = await s.texto('/cuenta', ana);
  assert.ok(/href="\/vista\?v=catalogo[^"]*"[^>]*aria-current="true"/.test(sinElegir), 'sin cookie, catálogo es lo marcado');
  assert.ok(sinElegir.includes('href="/vista?v=lista&amp;volver=%2Fcuenta"'));
  const conLista = await (await s.pedir('/cuenta', { cookie: `${ana.cookie}; vista=lista` })).text();
  assert.ok(/href="\/vista\?v=lista[^"]*"[^>]*aria-current="true"/.test(conLista), 'con cookie, lista es lo marcado');
});

test('tolerancia cero: un caso grave rechaza, suspende la cuenta y un mod la puede levantar', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  s.filtro.decision = 'reject';
  s.filtro.grave = 'menores';
  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'x', cuerpo: 'contenido prohibido' } });
  assert.equal(r.status, 422);
  const u = s.db.prepare("SELECT banned_until, ban_reason FROM users WHERE identidad LIKE '%ana%'").get();
  assert.ok(u.banned_until > 1_800_000_000_000 + 365 * 86_400_000 && u.ban_reason.includes('menores'));

  s.filtro.decision = 'approve';
  s.filtro.grave = 'ninguna';
  const bloqueada = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'y', cuerpo: 'otro' } });
  assert.notEqual(bloqueada.status, 303);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM threads').get().n, 0);

  const mod = await s.entrar('mod');
  const panel = await s.texto('/mod', mod);
  assert.ok(panel.includes('abuso infantil (permanente)') && panel.includes('contenido prohibido'));
  const id = s.db.prepare("SELECT id FROM users WHERE identidad LIKE '%ana%'").get().id;
  await s.pedir(`/mod/u/${id}/levantar`, { sesion: mod, datos: {} });
  assert.equal(s.db.prepare('SELECT banned_until FROM users WHERE id = ?').get(id).banned_until, null);
});

test('barra inferior y botón de tema', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const anon = await s.texto('/');
  assert.ok(anon.includes('class="abajo"') && anon.includes('href="/entrar"') && anon.includes('class="boton-tema menu-cab"'));
  const ana = await s.entrar('ana');
  const conSesion = await s.texto('/b/cultura', ana);
  assert.ok(conSesion.includes('href="/b/cultura?publicar=1#publicar"') && conSesion.includes('>Respuestas</a>'));
  assert.ok((await s.texto('/?publicar=1', ana)).includes('id="publicar" open'));
});

test('versión texto: .txt, curl en la dirección normal, spoilers tapados y 404', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Libros', cuerpo: '>una cita\nhola [spoiler]final[/spoiler]' } });

  const r = await s.pedir('/h/1.txt');
  assert.match(r.headers.get('content-type'), /^text\/plain/);
  const txt = await r.text();
  assert.ok(txt.includes('Libros') && txt.includes('> una cita') && txt.includes('[spoiler: leelo en la web]'));
  assert.ok(!txt.includes('final') && !txt.includes('<'));

  const curl = await fetch(s.base + '/h/1', { headers: { 'user-agent': 'curl/8.5.0' } });
  assert.match(curl.headers.get('content-type'), /^text\/plain/);
  assert.ok((await (await fetch(s.base + '/', { headers: { 'user-agent': 'curl/8.5.0' } })).text()).includes('Últimas publicaciones'));
  assert.match((await s.pedir('/h/1')).headers.get('content-type'), /^text\/html/);

  assert.ok((await s.texto('/b/cultura.txt')).includes('Libros'));
  assert.ok((await s.texto('/normas.txt')).includes('Sin acoso'));
  assert.equal((await s.pedir('/h/99.txt')).status, 404);
  assert.ok((await s.texto('/h/1')).includes('rel="alternate" type="text/plain"'));
});

test('cápsula Gemini: portada, publicación, 51 y host ajeno', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tls = await import('node:tls');
  const { crearCapsula } = await import('../src/gemini.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore' });

  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Libros', cuerpo: '>cita\nhola' } });

  const capsula = crearCapsula({ documento: s.documento, baseUrl: 'https://prueba', cert: fs.readFileSync(path.join(dir, 'c.pem')), key: fs.readFileSync(path.join(dir, 'k.pem')), hosts: ['localhost'] });
  await new Promise((r) => capsula.listen(0, '127.0.0.1', r));
  t.after(() => capsula.close());
  const port = capsula.address().port;
  const pedir = (url) => new Promise((resolve, reject) => {
    const c = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', rejectUnauthorized: false }, () => c.write(`${url}\r\n`));
    let d = '';
    c.on('data', (x) => (d += x)).on('end', () => resolve(d)).on('error', reject);
  });

  const portada = await pedir('gemini://localhost/');
  assert.ok(portada.startsWith('20 text/gemini') && portada.includes('=> /h/1 [Cultura] Libros'));
  const hilo = await pedir('gemini://localhost/h/1');
  assert.ok(hilo.includes('## Libros') && hilo.includes('> cita') && hilo.includes('=> https://prueba/h/1 Responder en la web'));
  assert.ok((await pedir('gemini://localhost/h/99')).startsWith('51'));
  assert.ok((await pedir('gemini://otro.sitio/')).startsWith('53'));
  // Auditoría 2026-09-25: un % inválido tiraba abajo todo el proceso (web incluida).
  assert.ok((await pedir('gemini://localhost/%E0')).startsWith('59'));
  assert.ok((await pedir('gemini://localhost/%ZZ')).startsWith('59'));
  assert.ok((await pedir('gemini://localhost/')).startsWith('20'), 'la cápsula sigue viva');
});

test('nuevo desde la última visita: se mantiene al recargar y se renueva tras una hora sin entrar', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Viejo', cuerpo: 'hola' } });
  // Primera visita de un lector sin cuenta: no se marca nada.
  const galleta = async (cookie) => {
    const r = await s.pedir('/', { cookie });
    const nueva = r.headers.getSetCookie().find((c) => c.startsWith('visita='))?.split(';')[0];
    return { html: await r.text(), cookie: nueva ?? cookie };
  };
  let v = await galleta();
  assert.ok(!v.html.includes('marca-nuevo'));
  // Lo que se publica durante esa primera visita ya se marca.
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'mientras navegás' } });
  v = await galleta(v.cookie);
  assert.ok(v.html.includes('1 nueva'));
  s.avanzar(2 * 3600);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Recién abierta', cuerpo: 'nueva' } });
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta nueva' } });
  s.avanzar(60);
  // Vuelve después de más de una hora: la publicación nueva y la respuesta nueva se marcan.
  v = await galleta(v.cookie);
  assert.match(v.html, /Recién abierta<\/a><\/strong><\/a>|marca-nuevo">nuevo/);
  assert.ok(v.html.includes('1 nueva'));
  // Recargar enseguida no las borra.
  s.avanzar(600);
  v = await galleta(v.cookie);
  assert.ok(v.html.includes('marca-nuevo">nuevo') && v.html.includes('1 nueva'));
  assert.ok((await (await s.pedir('/h/1', { cookie: v.cookie })).text()).includes('title="Desde tu visita anterior"'));
  // Tras otra hora sin entrar, lo que ya viste deja de ser nuevo.
  s.avanzar(2 * 3600);
  v = await galleta(v.cookie);
  assert.ok(!v.html.includes('marca-nuevo'));
  // Lo propio nunca se marca.
  assert.ok(!(await s.texto('/h/1', ana)).includes('Desde tu visita anterior'));
});

test('mod: los mensajes a revisar y las suspensiones automáticas muestran de dónde salieron', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bob = await s.entrar('bob');
  const mod = await s.entrar('mod');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Series', cuerpo: 'qué están viendo' } });
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'mensaje de antes' } });
  s.filtro.decision = 'reject';
  s.filtro.grave = 'abuso';
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: bob, datos: { cuerpo: '>>1\nalgo grave' } });
  s.filtro.grave = undefined;
  s.filtro.decision = 'queue';
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: '>>2\ndudoso' } });
  const panel = await s.texto('/mod', mod);
  const ctx = panel.match(/<details class="contexto-mod"[\s\S]*?<\/details>/g);
  assert.equal(ctx.length, 2);
  assert.ok(ctx.every((c) => c.includes('«Series»') && c.includes('href="/h/1"')));
  assert.ok(ctx[0].includes('No.1</a> <strong>(citado)') && ctx[0].includes('mensaje de antes'));
  assert.ok(ctx[1].includes('No.2</a> <strong>(citado)') && ctx[1].includes('qué están viendo'));
});

test('búsqueda sin spoilers, avisos de lo guardado y links en publicaciones largas', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const cami = await s.entrar('cami');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'F1', cuerpo: 'ganó [spoiler]Colapinto[/spoiler] al final' } });
  // La búsqueda no encuentra ni muestra lo tapado.
  assert.ok(!(await s.texto('/buscar?q=Colapinto')).includes('Colapinto</mark>'));
  assert.ok(!(await s.texto('/buscar?q=final')).match(/Colapinto/));
  // Guardar avisa cuando otra persona comenta; a quien comenta, no.
  await s.pedir('/h/1/guardar', { sesion: cami, datos: {} });
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'qué carrera' } });
  const avisos = await s.texto('/respuestas', cami);
  assert.ok(avisos.includes('comentó en una publicación que guardaste'));
  s.avanzar(40);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'otra más' } });
  const hilo = await s.texto('/h/1');
  // Con pocas respuestas no hay "Ir al final"; con muchas, sí.
  assert.ok(!hilo.includes('Ir al final'));
  for (let i = 0; i < 8; i++) {
    s.avanzar(40);
    await s.pedir('/h/1/responder', { sesion: i % 2 ? bea : cami, datos: { cuerpo: `mensaje ${i}` } });
  }
  const larga = await s.texto('/h/1');
  assert.ok(larga.includes('href="#fin">↓ Ir al final') && larga.includes('id="fin"><a href="#arriba">'));
});

test('una base con la tabla de avisos vieja se migra sin perder avisos', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const Database = (await import('better-sqlite3')).default;
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'avisos-')), 'vieja.db');
  const nueva = openDb(archivo);
  nueva.prepare("INSERT INTO users (identidad, created_at) VALUES ('google:1', 1)").run();
  nueva.prepare("INSERT INTO threads (board, subject, created_at, bumped_at) VALUES ('cultura', 'x', 1, 1)").run();
  nueva.prepare("INSERT INTO posts (thread_id, user_id, body, created_at, status) VALUES (1, 1, 'hola', 1, 'published')").run();
  nueva.close();
  // Se vuelve la tabla al esquema de antes (sin 'guardado' en el CHECK), con un aviso adentro.
  const cruda = new Database(archivo);
  cruda.exec(`DROP TABLE notificaciones; CREATE TABLE notificaciones (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES posts (id), tipo TEXT NOT NULL CHECK (tipo IN ('comentario', 'respuesta')), created_at INTEGER NOT NULL,
    leida INTEGER NOT NULL DEFAULT 0, UNIQUE (user_id, post_id)); INSERT INTO notificaciones (user_id, post_id, tipo, created_at) VALUES (1, 1, 'comentario', 5);`);
  cruda.close();
  const db = openDb(archivo);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notificaciones').get().n, 1);
  db.prepare("UPDATE notificaciones SET tipo = 'guardado'").run();
  assert.ok(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'notificaciones_usuario'").get());
  db.close();
});

test('alcance: totales diarios de visitas solo con la clave', async (t) => {
  const s = await montar({ alcanceKey: 'clave-de-prueba' });
  t.after(s.cerrar);
  await fetch(s.base + '/', { headers: { 'user-agent': 'Mozilla/5.0' } });
  s.db.prepare("INSERT INTO visitas_dia (dia, vistas, visitantes, estimado) VALUES ('2026-09-24', 100, 10, 1)").run();
  assert.equal((await s.pedir('/api/alcance.json')).status, 404);
  const mal = await fetch(s.base + '/api/alcance.json', { headers: { authorization: 'Bearer otra' } });
  assert.equal(mal.status, 404);
  const r = await fetch(s.base + '/api/alcance.json', { headers: { authorization: 'Bearer clave-de-prueba' } });
  const { dias } = await r.json();
  assert.deepEqual(dias[0], { dia: '2026-09-24', vistas: 100, visitantes: 10, estimado: true });
  assert.ok(dias[1].vistas >= 1 && dias[1].estimado === false);
  const sin = await montar();
  t.after(sin.cerrar);
  assert.equal((await fetch(sin.base + '/api/alcance.json', { headers: { authorization: 'Bearer ' } })).status, 404);
});

test('Gemini: vincular un certificado con un código, responder y publicar en pasos', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tls = await import('node:tls');
  const { crearCapsula } = await import('../src/gemini.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-'));
  const certificado = (nombre) => {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1',
      '-subj', `/CN=${nombre}`, '-keyout', path.join(dir, `${nombre}-k.pem`), '-out', path.join(dir, `${nombre}-c.pem`)], { stdio: 'ignore' });
    return { cert: fs.readFileSync(path.join(dir, `${nombre}-c.pem`)), key: fs.readFileSync(path.join(dir, `${nombre}-k.pem`)) };
  };
  const servidor = certificado('localhost');
  const cliente = certificado('bob');

  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Libros', cuerpo: 'hola' } });

  const capsula = crearCapsula({ documento: s.documento, escritura: s.gemini, baseUrl: 'https://prueba', ...servidor, hosts: ['localhost'] });
  await new Promise((r) => capsula.listen(0, '127.0.0.1', r));
  t.after(() => capsula.close());
  const port = capsula.address().port;
  const pedir = (url, conCert = true) => new Promise((resolve, reject) => {
    const c = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', rejectUnauthorized: false, ...(conCert ? cliente : {}) }, () => c.write(`${url}\r\n`));
    let d = '';
    c.on('data', (x) => (d += x)).on('end', () => resolve(d)).on('error', reject);
  });

  // Las nuevas páginas y su navegación también funcionan sobre TLS, sin certificado.
  const inicio = await pedir('gemini://localhost/', false);
  assert.ok(inicio.includes('=> /secciones Secciones') && inicio.includes('=> /top Más comentadas'));
  assert.ok((await pedir('gemini://localhost/secciones', false)).includes('## Secciones'));
  assert.ok((await pedir('gemini://localhost/top?estado=abiertas', false)).includes('[Actual] Abiertas'));
  assert.ok(inicio.includes('=> /estadisticas Estadísticas'));
  const visitasAntes = s.db.prepare('SELECT * FROM visitas_dia ORDER BY dia').all();
  for (const periodo of ['30', '60', '90', 'siempre', 'invalido']) {
    const r = await pedir(`gemini://localhost/estadisticas?periodo=${periodo}`, false);
    assert.match(r, /^20 text\/gemini/);
    assert.ok(r.includes(`[Actual] ${periodo === 'siempre' ? 'Desde siempre' : `${periodo === 'invalido' ? '30' : periodo} días`}`));
    assert.doesNotMatch(r, /costo|tokens|orgánico|sintético|\/mod\/estadisticas/i);
  }
  assert.deepEqual(s.db.prepare('SELECT * FROM visitas_dia ORDER BY dia').all(), visitasAntes, 'leer Gemini no cuenta visitas');
  assert.ok(!inicio.includes('/h/1/guardar') && !inicio.includes('/p/1/ignorar'));

  // La lectura sigue igual y ofrece escribir; la versión texto no.
  assert.ok((await pedir('gemini://localhost/h/1')).includes('=> /h/1/responder Responder'));
  assert.ok(!(await s.texto('/h/1.txt')).includes('/responder'));
  // Sin certificado: 60. Con uno sin vincular: un código, nunca se publica.
  assert.ok((await pedir('gemini://localhost/h/1/responder', false)).startsWith('60'));
  const sinVincular = await pedir('gemini://localhost/h/1/responder?hola');
  const codigo = sinVincular.match(/TXT-[A-Z0-9]{6}/)[0];
  assert.ok(sinVincular.startsWith('20') && sinVincular.includes('https://prueba/cuenta#gemini'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 1);
  assert.equal((await pedir('gemini://localhost/h/1/responder')).match(/TXT-[A-Z0-9]{6}/)[0], codigo, 'mismo código mientras está vigente');
  assert.ok((await pedir('gemini://localhost/p/1/ignorar/autor/poner')).includes(codigo), 'sin vincular no ignora');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);

  // Vincular desde la web: un código inventado no sirve; el bueno sí, una sola vez.
  const bob = await s.entrar('bob');
  assert.match((await s.pedir('/cuenta/gemini', { sesion: bob, datos: { codigo: 'TXT-AAAAAA' } })).headers.get('location'), /gemini-invalido/);
  assert.match((await s.pedir('/cuenta/gemini', { sesion: bob, datos: { codigo: codigo.toLowerCase() } })).headers.get('location'), /gemini-ok/);
  assert.match((await s.pedir('/cuenta/gemini', { sesion: ana, datos: { codigo } })).headers.get('location'), /gemini-invalido/);
  assert.ok((await s.texto('/cuenta', bob)).includes('Desvincular'));

  // El certificado vinculado a un mod recibe exactamente las mismas estadísticas públicas.
  const publico = await pedir('gemini://localhost/estadisticas?periodo=60', false);
  const vinculado = s.db.prepare('SELECT u.id, u.role FROM users u JOIN gemini_llaves g ON g.user_id = u.id').get();
  s.db.prepare("UPDATE users SET role = 'mod' WHERE id = ?").run(vinculado.id);
  assert.equal((await pedir('gemini://localhost/estadisticas?periodo=60')), publico);
  assert.match(await pedir('gemini://localhost/mod/estadisticas'), /^51 /);
  s.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(vinculado.role, vinculado.id);

  // Las acciones de los listados usan las mismas rutas y la cuenta vinculada.
  const listado = await pedir('gemini://localhost/b/cultura');
  assert.ok(listado.includes('=> /h/1/guardar ↳ Guardar') && listado.includes('=> /p/1/ignorar ↳ Ignorar / dejar de ignorar'));
  assert.ok(!(await s.texto('/b/cultura.txt', bob)).includes('/h/1/guardar'));

  // Ignorar: cada opción se cambia por separado; solo afecta a la cuenta vinculada.
  assert.ok(!(await pedir('gemini://localhost/h/1', false)).includes('/p/1/ignorar'));
  assert.ok(!(await s.texto('/h/1.txt', bob)).includes('/p/1/ignorar'));
  assert.ok((await pedir('gemini://localhost/h/1')).includes('=> /p/1/ignorar Ignorar / dejar de ignorar'));
  assert.ok((await pedir('gemini://localhost/p/1/ignorar', false)).startsWith('60'));
  const opciones = await pedir('gemini://localhost/p/1/ignorar');
  assert.ok(opciones.includes('=> /p/1/ignorar/autor/poner Ignorar autor ID'));
  assert.ok(opciones.includes('=> /p/1/ignorar/hilo/poner Ignorar publicación'));
  assert.equal((await pedir('gemini://localhost/p/1/ignorar/hilo/poner')).trim(), '30 gemini://localhost/p/1/ignorar');
  assert.ok((await pedir('gemini://localhost/')).includes('[Ignorada]'));
  assert.ok((await pedir('gemini://localhost/h/1')).includes('· ignorado'));
  assert.ok(!(await s.texto('/', ana)).includes('Ignorada'), 'no afecta a otras cuentas');
  assert.ok((await pedir('gemini://localhost/p/1/ignorar')).includes('/hilo/quitar Dejar de ignorar publicación'));
  await pedir('gemini://localhost/p/1/ignorar/autor/poner');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 2);
  await pedir('gemini://localhost/p/1/ignorar/hilo/quitar');
  await pedir('gemini://localhost/p/1/ignorar/autor/quitar');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
  assert.ok((await pedir('gemini://localhost/p/1/ignorar/mensaje/poner')).startsWith('51'));
  assert.ok((await pedir('gemini://localhost/p/99/ignorar')).startsWith('51'));

  // Guardados: desde Gemini usa la cuenta del certificado vinculado.
  assert.ok((await pedir('gemini://localhost/h/1')).includes('=> /h/1/guardar Guardar'));
  assert.ok((await pedir('gemini://localhost/h/1/guardar')).includes('Guardada'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM guardados').get().n, 1);
  assert.ok((await pedir('gemini://localhost/h/1')).includes('=> /h/1/guardar/quitar Sacar de guardados'));
  assert.ok((await pedir('gemini://localhost/')).includes('=> /h/1/guardar/quitar ↳ Sacar de guardados'));
  assert.ok((await pedir('gemini://localhost/guardados')).includes('=> /h/1 [Cultura] Libros'));
  assert.ok((await pedir('gemini://localhost/h/1/guardar/quitar')).includes('Sacada de guardados'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM guardados').get().n, 0);
  assert.ok((await pedir('gemini://localhost/guardados')).includes('No tenés publicaciones guardadas.'));

  // Responder: 10 pide el texto; con el texto, publica como bob y redirige con 30.
  assert.ok((await pedir('gemini://localhost/h/1/responder')).startsWith('10 '));
  const r = await pedir(`gemini://localhost/h/1/responder?${encodeURIComponent('desde gemini, ¿se ve?')}`);
  assert.equal(r.trim(), 'gemini://localhost/h/1'.replace(/^/, '30 '));
  const post = s.db.prepare('SELECT * FROM posts ORDER BY id DESC LIMIT 1').get();
  assert.equal(post.body, 'desde gemini, ¿se ve?');
  assert.equal(post.user_id, s.db.prepare("SELECT user_id FROM gemini_llaves").get().user_id);
  // Mismos límites que la web: otra respuesta enseguida no pasa.
  assert.ok((await pedir(`gemini://localhost/h/1/responder?otra`)).includes('Esperá'));
  assert.ok(!(await pedir('gemini://localhost/h/1')).includes(`/p/${post.id}/ignorar`), 'no ignora el propio mensaje');
  assert.ok((await pedir(`gemini://localhost/p/${post.id}/ignorar`)).startsWith('51'));
  s.avanzar(60);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta de ana' } });
  const respuesta = s.db.prepare('SELECT id FROM posts ORDER BY id DESC LIMIT 1').get().id;
  assert.ok((await pedir(`gemini://localhost/p/${respuesta}/ignorar`)).includes(`/mensaje/poner Ignorar mensaje No.${respuesta}`));
  await pedir(`gemini://localhost/p/${respuesta}/ignorar/mensaje/poner`);
  assert.ok((await pedir('gemini://localhost/h/1')).includes(`No.${respuesta} · ID`));
  assert.ok(!(await pedir('gemini://localhost/h/1')).includes('respuesta de ana'));
  assert.ok((await s.texto('/h/1', ana)).includes('respuesta de ana'));
  await pedir(`gemini://localhost/p/${respuesta}/ignorar/mensaje/quitar`);
  assert.ok((await pedir('gemini://localhost/h/1')).includes('respuesta de ana'));
  await pedir(`gemini://localhost/p/${respuesta}/ignorar/autor/poner`);
  assert.ok((await pedir(`gemini://localhost/p/${respuesta}/ignorar`)).includes('/autor/quitar Dejar de ignorar autor'));
  await pedir(`gemini://localhost/p/${respuesta}/ignorar/autor/quitar`);
  s.db.prepare("UPDATE posts SET status = 'queued' WHERE id = ?").run(respuesta);
  assert.ok((await pedir(`gemini://localhost/p/${respuesta}/ignorar`)).startsWith('51'));
  s.db.prepare("UPDATE posts SET status = 'published' WHERE id = ?").run(respuesta);

  // Publicar en pasos: sección → asunto → mensaje.
  const secciones = await pedir('gemini://localhost/publicar');
  assert.ok(secciones.includes('## Cultura\n=> /publicar/cultura Cultura\n=> /publicar/musica Música'));
  assert.ok(secciones.includes('=> /publicar/actualidad Actualidad') && secciones.includes('## El foro'));
  assert.ok((await pedir('gemini://localhost/publicar/musica')).startsWith('10 '));
  assert.equal((await pedir('gemini://localhost/publicar/musica?Discos%20nuevos')).trim(), '30 gemini://localhost/publicar/musica/mensaje');
  assert.ok((await pedir('gemini://localhost/publicar/musica/mensaje')).startsWith('10 Discos nuevos'));
  s.filtro.decision = 'reject';
  const rechazo = await pedir('gemini://localhost/publicar/musica/mensaje?malo');
  assert.ok(rechazo.includes('Tu mensaje fue a moderación.') && !rechazo.includes('ataca'));
  s.filtro.decision = 'approve';
  const hecho = await pedir('gemini://localhost/publicar/musica/mensaje?Recomienden%20algo');
  assert.match(hecho.trim(), /^30 gemini:\/\/localhost\/h\/\d+$/);
  const hilo = s.db.prepare("SELECT * FROM threads WHERE board = 'musica'").get();
  assert.equal(hilo.subject, 'Discos nuevos');

  // Suspendido: no escribe. Borrar la cuenta borra la llave.
  s.db.prepare("UPDATE users SET banned_until = ? WHERE id = ?").run(9e15, post.user_id);
  s.avanzar(60);
  assert.ok((await pedir('gemini://localhost/h/1/responder?sigo')).includes('No se publicó'));
  s.db.prepare("UPDATE users SET banned_until = NULL WHERE id = ?").run(post.user_id);
  await s.pedir('/cuenta/borrar', { sesion: bob, datos: { confirmar: '1' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM gemini_llaves').get().n, 0);
  assert.ok((await pedir('gemini://localhost/h/1/responder')).includes('TXT-'), 'vuelve a pedir vincular');
  assert.ok((await pedir('gemini://localhost/p/1/ignorar/autor/poner')).includes('Vincular este certificado'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
});

test('auditoría: texto y Gemini no dejan pasar controles ni sintaxis del usuario; /tema no redirige afuera', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Prueba', cuerpo: '=> gemini://evil.example/ click\n### No.99 · OP falso\nhola' } });
  const { aGemtext } = await import('../src/documentos.js');
  const gem = aGemtext(s.documento('/h/1'), { baseUrl: 'https://prueba' });
  assert.ok(!/^=> gemini:\/\/evil/m.test(gem) && !/^### No\.99/m.test(gem));
  const txt = await s.texto('/h/1.txt');
  assert.ok(/^ {2}### No\.99/m.test(txt));
  // U+009B guardado antes del filtro nuevo no sale en la versión texto.
  s.db.prepare("UPDATE posts SET body = 'a' || char(155) || '31mb' WHERE id = 1").run();
  assert.ok(!(await s.texto('/h/1.txt')).includes(String.fromCharCode(155)));
  for (const malo of ['/\\evil.com', '//evil.com', '/\\/evil.com', 'https://evil.com', '/\tevil']) {
    const r = await s.pedir(`/tema?t=claro&volver=${encodeURIComponent(malo)}`);
    assert.equal(r.headers.get('location'), '/', malo);
  }
  assert.equal((await s.pedir('/tema?t=claro&volver=%2Fh%2F1')).headers.get('location'), '/h/1');
});

test('auditoría: una sola moderación en vuelo por cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const envios = Array.from({ length: 5 }, (_, i) =>
    s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: `Hilo ${i}`, cuerpo: 'texto' } }));
  await Promise.all(envios);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM threads').get().n, 1);
});

test('doble toque: el mismo envío repetido termina en un solo mensaje y sin error', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const datos = { asunto: 'Una vez', cuerpo: 'toqué dos veces' };
  const rs = await Promise.all([1, 2, 3].map(() => s.pedir('/b/cultura/hilo', { sesion: ana, datos })));
  assert.deepEqual(rs.map((r) => r.status), [303, 303, 303]);
  assert.deepEqual(new Set(rs.map((r) => r.headers.get('location'))).size, 1);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM threads').get().n, 1);
  // Un toque que llega cuando el primero ya terminó también va al mensaje existente.
  const tarde = await s.pedir('/b/cultura/hilo', { sesion: ana, datos });
  assert.equal(tarde.headers.get('location'), '/h/1');
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta única' } });
  const otra = await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta única' } });
  assert.equal(otra.headers.get('location'), '/h/1#p2');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 2);
});

test('vista previa: formatea sin publicar y sin pasar por el filtro', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  s.filtro.decision = 'reject';   // si se llamara al filtro, rechazaría
  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Borrador', cuerpo: '>una cita\nhola', vista: '1' } });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes('class="vista-previa"') && html.includes('<span class="verde">&gt;una cita</span>'));
  assert.ok(html.includes('>&gt;una cita\nhola</textarea>'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM threads').get().n, 0);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM rechazos').get().n, 0);
});

test('cambiar el tema nunca manda a una ruta que solo acepta POST', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Libros', cuerpo: 'hola' } });
  const volver = (html, esperado) => {
    const href = html.match(/href="\/tema\?t=claro&amp;volver=([^"]+)"/)[1];
    assert.equal(decodeURIComponent(href), esperado);
  };

  // La página se dibujó desde un POST (vista previa o error): /b/cultura/hilo no acepta GET.
  const previa = await (await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Borrador', cuerpo: 'hola', vista: '1' } })).text();
  volver(previa, '/b/cultura');

  s.filtro.decision = 'reject';
  const error = await (await s.pedir('/hilo', { sesion: ana, datos: { tablon: 'cultura', asunto: 'Rechazado', cuerpo: 'nope' } })).text();
  volver(error, '/');
  const hilo = await (await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'nope', vista: '1' } })).text();
  volver(hilo, '/h/1');

  // ?cita= es de una sola vez: si volviera con ella, el servidor escribiría el >>N otra vez en el
  // mensaje y el borrador (que ya lo tiene adentro) no entraría.
  volver(await s.texto('/h/1?cita=1', ana), '/h/1');
  volver(await s.texto('/h/1?vista=lista', ana), '/h/1?vista=lista');
  volver(await s.texto('/b/cultura?publicar=1', ana), '/b/cultura?publicar=1');
});

test('lupa: busca sin tildes, incluye el archivo, no muestra lo oculto y no rompe con sintaxis rara', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Canciones de otoño', cuerpo: 'Busco una canción de Spinetta <b>' } });
  s.avanzar(601);
  s.filtro.decision = 'queue';
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Oculto', cuerpo: 'spinetta en revisión' } });
  s.db.prepare('UPDATE threads SET archived = 1 WHERE id = 1').run();

  const r = await s.texto('/buscar?q=cancion+spinet');
  assert.ok(r.includes('href="/h/1#p1"') && r.includes('<mark>') && r.includes('archivada'));
  assert.ok(!r.includes('en revisión'));
  assert.ok(!(await s.texto('/buscar?q=spinetta')).includes('en revisión'));
  // El <b> que escribió la persona sale escapado dentro del resultado.
  assert.ok(!/class="res-fragmento">[^\n]*<b>/.test(r));
  for (const raro of ['"', 'AND OR NOT', '*', 'a"b(c)', 'NEAR(x y)']) {
    assert.equal((await s.pedir(`/buscar?q=${encodeURIComponent(raro)}`)).status, 200, raro);
  }
  assert.ok((await s.texto('/')).includes('href="/buscar"'));
});

test('prueba en sombra: guarda lo que diría Jev, no decide nada y un error no molesta', async (t) => {
  let llamadas = 0;
  const sombra = async () => {
    llamadas++;
    if (llamadas === 2) throw new Error('TypeSafe 503');
    return { modelo: 'jev-1.13.0', tokens: 500, ms: 90, respuestas: {
      grave: { type: 'choice', choice: 'ninguna', probabilities: { ninguna: 0.97 }, confidence: 0.9 },
      respeto: { type: 'noul', noul: 0.8 }, spam: { type: 'noul', noul: 0.05 },
    } };
  };
  const s = await montar({ sombra });
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Uno', cuerpo: 'hola' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Dos', cuerpo: 'chau' } });
  await new Promise((r) => setTimeout(r, 30));
  // Claude aprobó los dos: se publicaron igual, aunque Jev habría rechazado uno y falló en el otro.
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM threads WHERE visible = 1").get().n, 2);
  const filas = s.db.prepare('SELECT jev_decision, jev_rule, error FROM sombra_jev ORDER BY id').all();
  assert.deepEqual(filas[0], { jev_decision: 'reject', jev_rule: 'respeto', error: null });
  assert.match(filas[1].error, /503/);
  const mod = await s.entrar('mod');
  const panel = await s.texto('/mod/sombra', mod);
  assert.ok(panel.includes('Mensajes que vio Jev: <strong>2</strong>') && panel.includes('1 con error'));
  assert.equal((await s.pedir('/mod/sombra', { sesion: ana })).status, 404);
  assert.ok((await s.texto('/privacidad')).includes('TypeSafe'));
});

test('prueba en sombra: si no se puede guardar la comparación, queda en el log y se publica igual', async (t) => {
  const errores = t.mock.method(console, 'error', () => {});
  // Excepción síncrona, antes de devolver una promesa: antes se escapaba del .catch.
  const s = await montar({ sombra: () => { throw new Error('TypeSafe 503'); } });
  t.after(s.cerrar);
  s.db.exec(`CREATE TRIGGER fallo_sombra BEFORE INSERT ON sombra_jev BEGIN SELECT RAISE(FAIL, 'disco lleno'); END`);
  const ana = await s.entrar('ana');
  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Uno', cuerpo: 'hola' } });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(r.status, 303);
  assert.equal(s.db.prepare('SELECT visible FROM threads').get().visible, 1);
  assert.equal(errores.mock.callCount(), 1);
  assert.match(errores.mock.calls[0].arguments[1].message, /disco lleno/);
});

test('estadísticas: cuenta visitas sin bots ni estáticos, activos, y solo la ven los mods', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const nav = { 'user-agent': 'Mozilla/5.0 (iPhone)' };
  await fetch(s.base + '/', { headers: nav });
  await fetch(s.base + '/normas', { headers: nav });
  await fetch(s.base + '/', { headers: { 'user-agent': 'Googlebot/2.1' } });
  await fetch(s.base + '/static/style.css', { headers: nav });
  await fetch(s.base + '/index.txt', { headers: nav });
  // Cambiar el tema o la vista es un paso de ida y vuelta, no una página vista.
  await fetch(s.base + '/tema?t=claro&volver=%2F', { headers: nav, redirect: 'manual' });
  await fetch(s.base + '/vista?v=lista&volver=%2F', { headers: nav, redirect: 'manual' });
  const v = s.db.prepare('SELECT vistas, visitantes FROM visitas_dia').get();
  assert.deepEqual(v, { vistas: 2, visitantes: 1 });
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Hola', cuerpo: 'algo' } });
  // Costo: un millón de tokens de entrada de Claude (US$2) + un millón de Jev (US$0,042).
  s.db.prepare("UPDATE posts SET mod_model = 'claude-sonnet-5', mod_input_tokens = 1000000, mod_output_tokens = 0").run();
  s.db.prepare("INSERT INTO sombra_jev (created_at, tokens) VALUES ((SELECT MAX(created_at) FROM posts), 1000000)").run();
  const mod = await s.entrar('mod');
  const r = await fetch(s.base + '/mod/estadisticas', { headers: { cookie: mod.cookie, ...nav } });
  const html = await r.text();
  assert.ok(html.includes('Publicaciones hoy') && html.includes('<svg viewBox'));
  assert.match(html, /US\$2\.04<\/span><span class="tile-k">Costo de moderación hoy/);
  // Eje vertical con valores y, junto al título, el acumulado (o el promedio en lo que no se suma).
  assert.match(html, /class="eje-y">0<\/text>/);
  assert.match(html, /class="eje-y">US\$3\.00<\/text>/);
  assert.ok(html.includes('acumulado 2') && html.includes('acumulado US$2.04') && html.includes('promedio 0 por día'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM actividad_dia').get().n >= 1, true);
  assert.equal((await s.pedir('/mod/estadisticas', { sesion: ana })).status, 404);
  // No queda ninguna IP guardada: solo hashes del día.
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM visitantes_dia').all()).includes('127.0.0.1'));
});

test('estadísticas: orgánico (pidió /visto.css) y sintético, solo en la vista de mods', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const persona = { 'user-agent': 'Mozilla/5.0 (iPhone)' };
  const scraper = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64)' };
  const portada = await (await fetch(s.base + '/', { headers: persona })).text();
  assert.ok(portada.includes('<link rel="stylesheet" href="/visto.css">'), 'cada página pide el testigo');
  const testigo = await fetch(s.base + '/visto.css', { headers: persona });
  assert.equal(testigo.status, 200);
  assert.match(testigo.headers.get('content-type'), /text\/css/);
  assert.equal(testigo.headers.get('cache-control'), 'no-store');
  await fetch(s.base + '/normas', { headers: persona });
  await fetch(s.base + '/visto.css', { headers: persona });
  // El scraper baja dos páginas y nunca el testigo.
  await fetch(s.base + '/', { headers: scraper });
  await fetch(s.base + '/normas', { headers: scraper });
  // Un testigo sin vista contada antes (o de un bot) no suma.
  await fetch(s.base + '/visto.css', { headers: { 'user-agent': 'Mozilla/5.0 (Windows)' } });
  await fetch(s.base + '/visto.css', { headers: { 'user-agent': 'Googlebot/2.1' } });
  const v = s.db.prepare('SELECT vistas, visitantes, vistas_org, visitantes_org FROM visitas_dia').get();
  assert.deepEqual(v, { vistas: 4, visitantes: 2, vistas_org: 2, visitantes_org: 1 });

  const mod = await s.entrar('mod');
  const privada = await s.texto('/mod/estadisticas', mod);
  // (el ingreso del mod también cuenta como vista sintética: es un fetch que no pide el testigo)
  assert.match(privada, /1<\/span><span class="tile-k">Visitantes orgánicos hoy/);
  assert.ok(privada.includes('Visitantes sintéticos hoy'));
  assert.ok(privada.includes('Visitas sintéticas'));
  // Visitas y visitantes: orgánico, sintético y total superpuestos en el mismo gráfico.
  assert.equal((privada.match(/class="linea sintetico"/g) ?? []).length, 4, 'dos gráficos, cada uno dibujado ancho y angosto');
  assert.ok(privada.includes('class="linea total"') && privada.includes('class="leyenda"'));
  // Interruptores: la leyenda apaga y prende cada línea; el período se conserva y la última no se apaga.
  assert.ok(privada.includes('href="/mod/estadisticas?ocultar=sintetico"'));
  const sinSint = await s.texto('/mod/estadisticas?periodo=60&ocultar=sintetico', mod);
  assert.ok(!sinSint.includes('class="linea sintetico"') && sinSint.includes('class="linea organico"'));
  assert.ok(sinSint.includes('class="sintetico apagada"') && sinSint.includes('href="/mod/estadisticas?periodo=60"'), 'volver a prenderla');
  assert.ok(sinSint.includes('href="/mod/estadisticas?periodo=90&amp;ocultar=sintetico"'), 'el período conserva lo oculto');
  const soloTotal = await s.texto('/mod/estadisticas?ocultar=organico,sintetico', mod);
  assert.ok(soloTotal.includes('class="linea total"') && !soloTotal.includes('class="linea organico"'));
  assert.ok(!/<a href="[^"]*" class="total"/.test(soloTotal), 'la última prendida no se puede apagar');
  const todas = await s.texto('/mod/estadisticas?ocultar=organico,sintetico,total', mod);
  assert.ok(todas.includes('class="linea organico"'), 'ocultar las tres = no ocultar ninguna');
  const publica = await s.texto('/estadisticas');
  assert.ok(!/orgánic|sintétic|visto\.css/i.test(publica.replace(/<link rel="stylesheet" href="\/visto\.css">/, '')), 'la pública no muestra la diferencia');
});

test('guardados: guardar, verlos desde la portada, sacarlos y borrarlos con la cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Para-leer-despues', cuerpo: 'texto' } });

  assert.ok((await s.texto('/', bea)).includes('href="/guardados"'), 'la portada lleva a guardados');
  assert.ok(!(await s.texto('/')).includes('href="/guardados"'), 'sin sesión no aparece');
  assert.equal((await s.pedir('/guardados')).status, 303);
  assert.ok(!(await s.texto('/guardados', bea)).includes('Para-leer-despues'));

  // Sin CSRF no se guarda.
  assert.equal((await s.pedir('/h/1/guardar', { cookie: bea.cookie, datos: {} })).status, 403);

  const r = await s.pedir('/h/1/guardar', { sesion: bea, datos: {} });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/h/1');
  assert.ok((await s.texto('/guardados', bea)).includes('Para-leer-despues'));
  const hilo = await s.texto('/h/1', bea);
  assert.ok(hilo.includes('Sacar de guardados'));
  // Ningún <form> adentro de un <p>: el navegador cerraría el párrafo y el botón quedaría suelto.
  assert.ok(!/<p(?:\s[^>]*)?>(?:(?!<\/p>)[\s\S])*<form/.test(hilo));
  assert.ok(!(await s.texto('/guardados', ana)).includes('Para-leer-despues'), 'solo los ve quien guardó');

  await s.pedir('/h/1/guardar', { sesion: bea, datos: { quitar: '1' } });
  assert.ok(!(await s.texto('/guardados', bea)).includes('Para-leer-despues'));
  assert.equal((await s.pedir('/h/99/guardar', { sesion: bea, datos: {} })).status, 404);

  await s.pedir('/h/1/guardar', { sesion: bea, datos: {} });
  await s.pedir('/cuenta/borrar', { sesion: bea, datos: { confirmar: '1' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM guardados').get().n, 0);
});

test('la sección Música existe, se puede publicar y está en la barra', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  assert.equal((await s.pedir('/b/musica')).status, 200);
  const r = await s.pedir('/b/musica/hilo', { sesion: ana, datos: { asunto: 'Discos del año', cuerpo: 'qué están escuchando' } });
  assert.equal(r.status, 303);
  assert.ok((await s.texto('/')).includes('href="/b/musica"'));
});

test('borrar un mensaje propio: queda "Eliminado por su autor", sale de la búsqueda y baja el contador', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta de Zanahoria' } });
  assert.equal(s.db.prepare('SELECT reply_count FROM threads WHERE id = 1').get().reply_count, 1);

  // En tus mensajes aparece "Borrar" en lugar de "Reportar".
  const hilo = await s.texto('/h/1', bea);
  assert.ok(hilo.includes('<a class="reportar" href="/p/2/borrar" rel="nofollow">Borrar</a>'));
  assert.ok(!hilo.includes('href="/p/2/reportar"') && !hilo.includes('href="/p/1/borrar"'));
  const pagina = await s.texto('/p/2/borrar', bea);
  assert.ok(pagina.includes('action="/p/2/borrar"') && pagina.includes('Zanahoria') && pagina.includes('noindex'));

  // Solo el autor, con sesión y con CSRF.
  assert.equal((await s.pedir('/p/2/borrar')).headers.get('location'), '/entrar');
  assert.equal((await s.pedir('/p/2/borrar', { sesion: ana })).status, 404, 'ajeno');
  assert.equal((await s.pedir('/p/2/borrar', { sesion: ana, datos: {} })).status, 404, 'ajeno');
  assert.equal((await s.pedir('/p/2/borrar', { cookie: bea.cookie, datos: {} })).status, 403, 'sin CSRF');
  assert.ok((await s.texto('/buscar?q=Zanahoria')).includes('Zanahoria</mark>'));

  const r = await s.pedir('/p/2/borrar', { sesion: bea, datos: {} });
  assert.equal(r.headers.get('location'), '/h/1?aviso=mensaje-borrado#p2');
  const despues = await s.texto('/h/1');
  assert.ok(!despues.includes('Zanahoria') && despues.includes('Eliminado por su autor'));
  assert.equal(s.db.prepare('SELECT reply_count FROM threads WHERE id = 1').get().reply_count, 0);
  assert.ok(!(await s.texto('/buscar?q=Zanahoria')).includes('Zanahoria</mark>'));
  assert.equal((await s.pedir('/p/2/borrar', { sesion: bea, datos: {} })).status, 404, 'ya borrado');

  // En /mod no cuenta como eliminado por moderación.
  s.filtro.decision = 'queue';
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'otra' } });
  const mod = await s.entrar('mod');
  assert.ok((await s.texto('/mod', mod)).includes('0 eliminados antes'));
});

test('borrar el mensaje que abre la publicación borra la publicación entera, aunque tenga respuestas de otros', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Asunto Berenjena', cuerpo: 'texto-uno' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'respuesta-de-bea' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Asunto-dos', cuerpo: 'texto-dos' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: ana, datos: { cuerpo: 'me-respondo' } });

  assert.ok((await s.texto('/p/1/borrar', ana)).includes('se borra la publicación entera'), 'la confirmación lo avisa');
  const r = await s.pedir('/p/1/borrar', { sesion: ana, datos: {} });
  assert.equal(r.headers.get('location'), '/b/cultura?aviso=publicacion-borrada', 'vuelve a la sección');
  assert.ok((await s.texto('/b/cultura?aviso=publicacion-borrada', ana)).includes('Tu publicación quedó borrada.'));
  assert.equal((await s.pedir('/h/1')).status, 404, 'no queda abierta con las respuestas de otros');
  assert.equal((await s.pedir('/h/1', { sesion: bea })).status, 404);
  assert.ok(!(await s.texto('/b/cultura')).includes('Berenjena'));
  // Ya no se puede seguir respondiendo.
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'otra-de-bea' } });
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM posts WHERE body = 'otra-de-bea'").get().n, 0);
  assert.ok(!(await s.texto('/buscar?q=respuesta')).includes('respuesta-de-bea'), 'sale de la búsqueda');
  assert.ok((await s.texto('/buscar?q=texto')).includes('texto</mark>-dos'), 'la otra sigue en la búsqueda');
  assert.deepEqual(s.db.prepare('SELECT asunto, cuerpo FROM busqueda WHERE rowid = 1').get(), { asunto: '', cuerpo: '' });

  await s.pedir('/p/3/borrar', { sesion: ana, datos: {} });
  assert.equal((await s.pedir('/h/2')).status, 404, 'solo tenía respuestas propias');
  assert.ok(!(await s.texto('/b/cultura')).includes('Asunto-dos'));
});

test('lo que está en revisión o con reportes abiertos no se borra hasta que lo resuelva un mod', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'reportada' } });
  s.filtro.decision = 'queue';
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'en-revision' } });

  // En revisión: sin botón, y la página explica por qué.
  assert.ok(!(await s.texto('/h/1', bea)).includes('href="/p/3/borrar"'));
  assert.ok((await s.texto('/p/3/borrar', bea)).includes('lo resuelva un moderador'));
  assert.equal((await s.pedir('/p/3/borrar', { sesion: bea, datos: {} })).headers.get('location'), '/p/3/borrar');
  assert.equal(s.db.prepare('SELECT status FROM posts WHERE id = 3').get().status, 'queued');

  // Con un reporte abierto tampoco.
  await s.pedir('/p/2/reportar', { sesion: ana, datos: { motivo: 'respeto' } });
  const pagina = await s.texto('/p/2/borrar', bea);
  assert.ok(pagina.includes('lo resuelva un moderador') && !pagina.includes('action="/p/2/borrar"'));
  await s.pedir('/p/2/borrar', { sesion: bea, datos: {} });
  assert.ok((await s.texto('/h/1')).includes('reportada'));

  // Cuando el mod descarta el reporte, se puede.
  const mod = await s.entrar('mod');
  await s.pedir('/mod/p/2/descartar', { sesion: mod, datos: {} });
  await s.pedir('/p/2/borrar', { sesion: bea, datos: {} });
  assert.ok(!(await s.texto('/h/1')).includes('reportada'));
});

test('largo: un mensaje de 8.000 caracteres entra aunque sean de 3 bytes, y uno más no', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  // "語" ocupa 9 bytes en el formulario (%E8%AA%9E): 8.000 pasan los 64 KB del tope viejo.
  const r = await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Largo', cuerpo: '語'.repeat(8000) } });
  assert.equal(r.status, 303);
  assert.equal(s.db.prepare('SELECT length(body) AS n FROM posts').get().n, 8000);
  s.avanzar(31);
  const largo = await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'a'.repeat(8001) } });
  assert.ok((await largo.text()).includes('hasta 8000 caracteres'));
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 1);
});

test('publicar y responder: el navegador no rellena el formulario con lo ya enviado al volver atrás', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  assert.ok((await s.texto('/b/cultura', ana)).includes('<form class="form-post" method="post" autocomplete="off" action="/b/cultura/hilo">'));
  assert.ok((await s.texto('/h/1', ana)).includes('<form class="form-post" method="post" autocomplete="off" action="/h/1/responder" id="responder">'));
});

test('donde participaste: está en Respuestas y ya no en Mi cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Asunto Remolacha', cuerpo: 'arranque' } });
  const respuestas = await s.texto('/respuestas', ana);
  assert.ok(respuestas.includes('<h2>Donde participaste</h2>') && respuestas.includes('Asunto Remolacha'));
  const cuenta = await s.texto('/cuenta', ana);
  assert.ok(!cuenta.includes('Donde participaste') && !cuenta.includes('Asunto Remolacha'));
  assert.ok(cuenta.includes('<h2>Preferencias</h2>') && cuenta.includes('Borrar la cuenta'));
});

test('aviso de moderación: los mods ven cuántos mensajes esperan en /mod, y nadie más', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const mod = await s.entrar('mod');
  assert.ok(!(await s.texto('/', mod)).includes('mod-pendientes'), 'sin nada pendiente no aparece');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.filtro.decision = 'queue';
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'en revisión' } });
  // Un reporte abierto sobre el mensaje publicado suma otro.
  await s.pedir('/p/1/reportar', { sesion: bea, datos: { motivo: 'respeto' } });
  const pagina = await s.texto('/', mod);
  assert.ok(pagina.includes('<a class="icono mod-pendientes" href="/mod"') && pagina.includes('<span class="badge">2</span></a>'));
  assert.ok(pagina.includes('Moderación (2)'));
  assert.ok(!(await s.texto('/', ana)).includes('mod-pendientes'), 'un usuario común no lo ve');
  await s.pedir('/mod/p/1/descartar', { sesion: mod, datos: {} });
  assert.ok((await s.texto('/', mod)).includes('Moderación (1)'));
});

test('sin "Leé 421" (2026-10-31): el zócalo de arriba ya lleva a 421', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const pagina = await s.texto('/');
  assert.ok(!pagina.includes('leer-421') && !pagina.includes('Leé 421'));
});

test('zócalo de 421: últimas notas arriba de todo, escapadas, con la copia oculta; sin notas no se dibuja', async (t) => {
  const { crearUltimasNotas } = await import('../src/nota421.js');
  const pedidos = [];
  const errores = t.mock.method(console, 'error', () => {});
  const posts = [
    { title: 'Nota <uno>', url: 'https://www.421.news/es/uno/' },
    { title: 'Dos', url: 'https://www.421.news/es/dos/' },
    { title: 'Afuera', url: 'https://otro.sitio/x/' },
  ];
  const notas = crearUltimasNotas({ pedir: async (url) => (pedidos.push(url), { ok: true, json: async () => ({ posts }) }), cada: 60_000 });
  await new Promise((r) => setImmediate(r));
  assert.match(pedidos[0], /limit=10&fields=title,url&filter=tag:hash-es%2Btag:-hash-oculta/);
  assert.deepEqual(notas().map((n) => n.titulo), ['Nota <uno>', 'Dos'], 'solo links de 421');
  assert.equal(errores.mock.callCount(), 0);

  const s = await montar({ notas421: notas });
  t.after(s.cerrar);
  const pagina = await s.texto('/');
  assert.ok(pagina.indexOf('class="zocalo"') < pagina.indexOf('class="cabecera"'), 'arriba de la barra');
  assert.equal(pagina.split('Nota &lt;uno&gt;').length - 1, 2, 'la lista va dos veces');
  assert.ok(pagina.includes('href="https://www.421.news/es/uno/?utm_source=txt&amp;utm_medium=zocalo"'));
  assert.ok(pagina.includes('<ul class="zocalo-lista" aria-hidden="true"><li><a href="https://www.421.news/es/uno/?utm_source=txt&amp;utm_medium=zocalo" tabindex="-1">'));

  const sin = await montar();
  t.after(sin.cerrar);
  assert.ok(!(await sin.texto('/')).includes('class="zocalo"'));
});

test('fijar: un mod fija una publicación y queda primera en la portada y en su sección; nadie más puede', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Vieja Anuncio', cuerpo: 'reglas' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Nueva Charla', cuerpo: 'hola' } });
  const orden = (html) => html.indexOf('Vieja Anuncio') < html.indexOf('Nueva Charla');
  assert.ok(!orden(await s.texto('/')), 'sin fijar, la más nueva va primero');

  // Un usuario común no ve el botón ni puede fijar.
  assert.ok(!(await s.texto('/h/1', ana)).includes('form="fijar"'));
  assert.equal((await s.pedir('/mod/h/1/fijar', { sesion: ana, datos: {} })).status, 404);

  const mod = await s.entrar('mod');
  assert.ok((await s.texto('/h/1', mod)).includes('<button class="enlace" form="fijar">Fijar</button>'));
  assert.equal((await s.pedir('/mod/h/1/fijar', { cookie: mod.cookie, datos: {} })).status, 403, 'sin CSRF');
  const r = await s.pedir('/mod/h/1/fijar', { sesion: mod, datos: {} });
  assert.equal(r.headers.get('location'), '/h/1');
  for (const ruta of ['/', '/b/cultura', '/?vista=lista']) {
    const html = await s.texto(ruta);
    assert.ok(orden(html), `${ruta}: la fijada va primero`);
    assert.ok(html.includes('<span class="marca-fijada">Fijada</span>'), `${ruta}: con la marca`);
  }
  assert.ok((await s.texto('/index.txt')).includes('[Fijada]'), 'también en la versión texto');
  assert.ok((await s.texto('/h/1', mod)).includes('>Desfijar</button>'));
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM mod_log WHERE accion = 'fijar'").get().n, 1);

  // Desfijar la devuelve a su lugar.
  await s.pedir('/mod/h/1/fijar', { sesion: mod, datos: {} });
  const despues = await s.texto('/');
  assert.ok(!orden(despues) && !despues.includes('marca-fijada'));
});

test('fijar: la ficha y el resumen de la fijada llevan la clase que la destaca', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Anuncio', cuerpo: 'reglas' } });
  const mod = await s.entrar('mod');
  await s.pedir('/mod/h/1/fijar', { sesion: mod, datos: {} });
  assert.ok((await s.texto('/')).includes('<article class="ficha fijada">'));
  assert.ok((await s.texto('/?vista=lista')).includes('<section class="hilo-resumen fijada">'));
});

test('versión texto: /texto.txt existe y cualquier otra .txt da un 404 en texto que explica qué se puede leer así (issue #30)', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const r = await s.pedir('/texto.txt');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/plain/);
  const cuerpo = await r.text();
  assert.ok(cuerpo.includes('Versión texto') && cuerpo.includes('curl http://prueba/b/juegos') && !cuerpo.includes('<'));
  assert.ok((await s.texto('/texto')).includes('<link rel="alternate" type="text/plain" href="http://prueba/texto.txt">'));

  for (const ruta of ['/privacidad.txt', '/formato.txt', '/cualquier-cosa.txt']) {
    const x = await s.pedir(ruta);
    assert.equal(x.status, 404, ruta);
    assert.match(x.headers.get('content-type'), /text\/plain/, ruta);
    const txt = await x.text();
    assert.ok(txt.includes('no tiene versión texto') && txt.includes('http://prueba/texto.txt'), ruta);
  }
  assert.equal((await s.pedir('/robots.txt')).status, 200, 'robots.txt sigue andando');
  const terminal = await fetch(s.base + '/texto', { headers: { 'user-agent': 'curl/8.5.0' } });
  assert.match(terminal.headers.get('content-type'), /text\/plain/, 'curl /texto responde en texto');
  assert.ok((await terminal.text()).includes('Versión texto'));
  assert.equal((await s.pedir('/normas.txt')).status, 200);
});

test('estadísticas públicas: cualquiera las ve, sin nada del costo de moderación; los mods siguen viendo el costo', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Hola', cuerpo: 'algo' } });
  s.db.prepare("UPDATE posts SET mod_model = 'claude-sonnet-5', mod_input_tokens = 1000000, mod_output_tokens = 0").run();

  const publica = await s.pedir('/estadisticas');
  assert.equal(publica.status, 200);
  const html = await publica.text();
  assert.ok(html.includes('Publicaciones hoy') && html.includes('Usuarios activos') && html.includes('<svg viewBox'));
  assert.ok(!/costo|US\$/i.test(html.replace(/<head>[\s\S]*?<\/head>/, '')), 'nada del costo');
  assert.ok(html.includes('href="/estadisticas"'), 'acceso en la barra y el pie');

  const mod = await s.entrar('mod');
  const privada = await s.texto('/mod/estadisticas', mod);
  assert.ok(privada.includes('Costo de moderación hoy') && privada.includes('US$2.00'));
  assert.ok((await s.texto('/sitemap.xml')).includes('/estadisticas'));
});

test('estadísticas en texto: base vacía, períodos, terminal y privacidad con sesión mod', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const { aGemtext } = await import('../src/documentos.js');
  const vacio = aGemtext(s.documento('/estadisticas', { periodo: 'siempre' }), { baseUrl: 'http://prueba' });
  assert.match(vacio, /\(1 días\)/);
  assert.match(vacio, /Visitas hoy: 0\./);
  assert.match(vacio, /Usuarios registrados: 0\./);
  assert.match(vacio, /Todavía no hay datos de visitas medidas/);
  assert.doesNotMatch(vacio, /NaN|Infinity|undefined/);
  const mod = await s.entrar('mod');
  await s.pedir('/b/cultura/hilo', { sesion: mod, datos: { asunto: 'Hola', cuerpo: 'algo' } });
  s.db.prepare("UPDATE posts SET created_at = created_at - 100 * 86400000, mod_model = 'claude-sonnet-5', mod_input_tokens = 1000000").run();
  for (const [periodo, rotulo] of [['30', 'Últimos 30 días'], ['60', 'Últimos 60 días'], ['90', 'Últimos 90 días'], ['siempre', 'Desde el principio'], ['7', 'Últimos 30 días'], ['constructor', 'Últimos 30 días']]) {
    const ruta = `/estadisticas.txt?periodo=${periodo}`;
    const r = await s.pedir(ruta);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/plain/);
    const txt = await r.text();
    assert.ok(txt.includes(rotulo));
    if (periodo === 'siempre') assert.ok(txt.includes('(101 días)'));
    assert.ok(txt.includes(`[Actual] ${periodo === 'siempre' ? 'Desde siempre' : `${['7', 'constructor'].includes(periodo) ? '30' : periodo} días`}`));
    assert.equal(await s.texto(ruta, mod), txt, 'la sesión mod no cambia los datos públicos');
    assert.doesNotMatch(txt, /costo|tokens|US\$|orgánico|sintético|\/mod\/|<svg/i);
    for (const agente of ['curl/8.5.0', 'Wget/1.21', 'HTTPie/3.2']) {
      const terminal = await fetch(`${s.base}/estadisticas?periodo=${periodo}`, { headers: { 'user-agent': agente } });
      assert.match(terminal.headers.get('content-type'), /^text\/plain/);
      assert.equal(await terminal.text(), txt);
    }
  }
  assert.equal(s.documento('/mod/estadisticas', {}, { id: 1, role: 'mod' }), null);
  assert.equal((await s.pedir('/mod/estadisticas.txt', { sesion: mod })).status, 404);
  assert.ok((await s.texto('/index.txt')).includes('http://prueba/estadisticas.txt'));
  assert.ok((await s.texto('/texto.txt')).includes('Estadísticas públicas'));
  assert.ok((await s.texto('/texto')).includes('href="/estadisticas.txt"'));
  assert.ok((await s.texto('/no-existe.txt')).includes('estadísticas públicas'));
});

test('estadísticas: períodos de 30, 60 y 90 días y desde siempre', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Hola', cuerpo: 'algo' } });
  // La primera publicación, 100 días atrás: "siempre" arranca ese día.
  s.db.prepare('UPDATE posts SET created_at = created_at - 100 * 86400000').run();
  const filas = (html) => (html.match(/<tr><td>\d{4}-\d{2}-\d{2}/g) ?? []).length;

  const treinta = await s.texto('/estadisticas');
  assert.ok(treinta.includes('Últimos 30 días') && filas(treinta) === 30);
  assert.ok(treinta.includes('href="/estadisticas?periodo=90"') && treinta.includes('href="/estadisticas" aria-current="true"'));
  for (const n of [60, 90]) {
    const r = await s.texto(`/estadisticas?periodo=${n}`);
    assert.ok(r.includes(`Últimos ${n} días`) && filas(r) === n, `${n} días`);
  }
  const siempre = await s.texto('/estadisticas?periodo=siempre');
  assert.ok(siempre.includes('Desde el principio') && filas(siempre) === 101, 'desde la primera publicación hasta hoy');
  assert.ok((await s.texto('/estadisticas?periodo=7')).includes('Últimos 30 días'), 'un período desconocido vuelve a 30');

  const mod = await s.entrar('mod');
  const privada = await s.texto('/mod/estadisticas?periodo=60', mod);
  assert.ok(privada.includes('Últimos 60 días') && privada.includes('href="/mod/estadisticas?periodo=90"') && privada.includes('Costo de moderación'));
});

test('eliminar desde la publicación: solo el admin ve el botón y el mensaje queda retirado sin pasar por /mod', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'mensaje-a-borrar' } });
  assert.ok(!(await s.texto('/h/1', ana)).includes('eliminar-admin'), 'un usuario común no lo ve');

  const mod = await s.entrar('mod'); // mod@gmail.com está en adminEmails: entra como admin
  const hilo = await s.texto('/h/1', mod);
  assert.ok(hilo.includes('<form method="post" action="/mod/p/2/eliminar">') && hilo.includes('name="volver" value="/h/1"'));
  const r = await s.pedir('/mod/p/2/eliminar', { sesion: mod, datos: { volver: '/h/1' } });
  assert.equal(r.headers.get('location'), '/h/1#p2');
  const despues = await s.texto('/h/1');
  assert.ok(!despues.includes('mensaje-a-borrar') && despues.includes('Eliminado por moderación'));
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM mod_log WHERE accion = 'eliminar'").get().n, 1);
  // Un volver que no es una publicación lleva a /mod (sin open redirect).
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'otro' } });
  assert.equal((await s.pedir('/mod/p/3/eliminar', { sesion: mod, datos: { volver: '//evil.com' } })).headers.get('location'), '/mod');
});

test('lo que escribe un admin no pasa por el filtro; lo de los demás sí', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  s.filtro.decision = 'reject';
  const mod = await s.entrar('mod'); // admin
  await s.pedir('/b/cultura/hilo', { sesion: mod, datos: { asunto: 'Aviso', cuerpo: 'texto del admin' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: mod, datos: { cuerpo: 'respuesta del admin' } });
  const posts = s.db.prepare('SELECT status, mod_model FROM posts ORDER BY id').all();
  assert.deepEqual(posts.map((p) => [p.status, p.mod_model]), [['published', 'admin'], ['published', 'admin']]);
  const ana = await s.entrar('ana');
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta de ana' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 2);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM rechazos').get().n, 1);
});

// --- Ignorar (issue #33) ------------------------------------------------------------------------

const ignorar = (s, sesion, post, datos = {}) => s.pedir(`/p/${post}/ignorar`, { sesion, datos });
const antes = (html, a, b) => {
  assert.ok(html.includes(a) && html.includes(b), `falta ${html.includes(a) ? b : a}`);
  return html.indexOf(a) < html.indexOf(b);
};

test('ignorar: un link al lado de Reportar y una página propia, con las opciones según el mensaje', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'una respuesta' } });

  const hilo = await s.texto('/h/1', ana);
  assert.ok(hilo.includes('<a class="reportar" href="/p/2/reportar" rel="nofollow">Reportar</a><a class="reportar" href="/p/2/ignorar" rel="nofollow">Ignorar</a>'));
  assert.ok(!hilo.includes('href="/p/1/ignorar"'), 'el propio mensaje no se ignora');
  assert.ok(!(await s.texto('/h/1')).includes('/ignorar"'), 'sin sesión no hay link');

  // El mensaje inicial: autor y publicación. Una respuesta: autor y ese mensaje.
  const op = await s.texto('/p/1/ignorar', bea);
  assert.ok(op.includes('action="/p/1/ignorar"') && op.includes('name="autor"') && op.includes('name="hilo"') && !op.includes('name="mensaje"'));
  assert.ok(op.includes('Ignorar autor') && op.includes('Ignorar hilo') && op.includes('arranque') && op.includes('noindex'));
  const resp = await s.texto('/p/2/ignorar', ana);
  assert.ok(resp.includes('name="autor"') && resp.includes('name="mensaje"') && !resp.includes('name="hilo"'));
  assert.ok(resp.includes('Ignorar mensaje') && !resp.includes('checked'));

  assert.equal((await s.pedir('/p/2/ignorar')).headers.get('location'), '/entrar');
  assert.equal((await s.pedir('/p/2/ignorar', { sesion: bea })).headers.get('location'), '/h/1#p2', 'el propio mensaje vuelve a la publicación');
  assert.equal((await ignorar(s, bea, 2, { mensaje: '1' })).headers.get('location'), '/h/1#p2');
  assert.equal((await s.pedir('/p/99/ignorar', { sesion: ana })).status, 404);
  const sinToken = await s.pedir('/p/2/ignorar', { cookie: ana.cookie, datos: { mensaje: '1' } });
  assert.equal(sinToken.status, 403);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
});

test('ignorar un mensaje: colapsado y al final de la publicación, solo para quien ignora; destildar lo deshace', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const cami = await s.entrar('cami');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'troleada-de-bea' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: cami, datos: { cuerpo: 'aporte-de-cami' } });

  const r = await ignorar(s, ana, 2, { mensaje: '1' });
  assert.equal(r.headers.get('location'), '/h/1?aviso=ignorado#p2');
  assert.deepEqual(s.db.prepare('SELECT user_id, entity_type, entity_id, ignored_at FROM ignorados').all(), [
    { user_id: 1, entity_type: 'mensaje', entity_id: '2', ignored_at: 1_800_000_062_000 },
  ]);

  const hilo = await s.texto('/h/1', ana);
  assert.ok(antes(hilo, 'id="p1"', 'id="p3"') && antes(hilo, 'id="p3"', 'class="separador-ignorados"') && antes(hilo, 'class="separador-ignorados"', 'id="p2"'));
  assert.match(hilo, /<article class="post respuesta ignorado" id="p2"><details><summary class="post-meta">/);
  assert.ok(hilo.includes('troleada-de-bea'), 'colapsado, no desaparece: se puede desplegar');
  assert.ok(hilo.includes('href="/p/2/ignorar" rel="nofollow">Dejar de ignorar</a>'));
  assert.ok((await s.texto('/p/2/ignorar', ana)).includes('name="mensaje" value="1" checked'));

  // Para el resto, igual que siempre.
  const deCami = await s.texto('/h/1', cami);
  assert.ok(antes(deCami, 'id="p2"', 'id="p3"') && !sinMenu(deCami).includes('ignorado'));

  await ignorar(s, ana, 2, {});
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
  const otraVez = await s.texto('/h/1', ana);
  assert.ok(antes(otraVez, 'id="p2"', 'id="p3"') && !otraVez.includes('separador-ignorados'));
});

test('ignorar autor: todos sus mensajes en esa publicación (por su ID ahí) y en ninguna otra', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Uno', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'primera-de-bea' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'respuesta-de-ana' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'segunda-de-bea' } });
  s.avanzar(31);
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Dos', cuerpo: 'hilo-de-bea' } });

  await ignorar(s, ana, 2, { autor: '1' });
  const fila = s.db.prepare('SELECT entity_type, entity_id FROM ignorados').get();
  const id = s.db.prepare('SELECT author_id FROM posts WHERE id = 2').get().author_id;
  assert.deepEqual(fila, { entity_type: 'autor', entity_id: id });
  assert.match(id, /^[\w-]{8}$/);
  const hilo = await s.texto('/h/1', ana);
  assert.ok(hilo.includes(`ID ${id}`), 'es el ID que se ve en la publicación');
  assert.match(hilo, /class="post respuesta ignorado" id="p2"/);
  assert.match(hilo, /class="post respuesta ignorado" id="p4"/);
  assert.ok(antes(hilo, 'id="p3"', 'id="p2"') && antes(hilo, 'id="p2"', 'id="p4"'), 'al final, en su orden');
  assert.ok(hilo.includes('2 mensajes ignorados'));
  // En otra publicación bea tiene otro ID: no se ignora.
  const dos = await s.texto('/h/2', ana);
  assert.ok(dos.includes('hilo-de-bea') && !sinMenu(dos).includes('ignorado'));
  assert.notEqual(s.db.prepare('SELECT author_id FROM posts WHERE id = 5').get().author_id, id);
});

test('ignorar hilo: al final de la portada y la sección, colapsado y por creación (no sube por bump)', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const cami = await s.entrar('cami');
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Viejo', cuerpo: 'a' } }); // 1, post 1
  s.avanzar(31);
  await s.pedir('/b/cultura/hilo', { sesion: cami, datos: { asunto: 'Medio', cuerpo: 'b' } }); // 2, post 2
  s.avanzar(31);
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Nuevo', cuerpo: 'c' } }); // 3, post 3
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: cami, datos: { cuerpo: 'bump' } }); // 1 queda primero
  s.db.prepare('UPDATE threads SET fijado = 1 WHERE id = 2').run(); // fijado, y aun así ignorado va al final

  await ignorar(s, ana, 1, { hilo: '1' });
  await ignorar(s, ana, 2, { hilo: '1' });
  for (const ruta of ['/', '/b/cultura', '/?vista=lista', '/b/cultura?vista=lista']) {
    // Sin el bloque de más comentadas, que va arriba de las fichas y también linkea publicaciones.
    const pagina = (await s.texto(ruta, ana)).replace(/<aside class="ficha mas-comentadas"[\s\S]*?<\/aside>/, '');
    // Nuevo; después las ignoradas por creación (Medio es más nueva que Viejo aunque Viejo tenga bump).
    assert.ok(antes(pagina, 'href="/h/3"', 'class="separador-ignorados"'), ruta);
    assert.ok(antes(pagina, 'class="separador-ignorados"', 'href="/h/2"') && antes(pagina, 'href="/h/2"', 'href="/h/1"'), ruta);
    assert.ok(pagina.includes('2 publicaciones ignoradas') && pagina.includes('href="/p/1/ignorar" rel="nofollow">Dejar de ignorar</a>'), ruta);
    assert.match(pagina, /class="(ficha|hilo-resumen) ignorado"><details><summary>/, ruta);
  }
  // Para los demás, el orden de siempre: fijado, bump.
  const deBea = await s.texto('/', bea);
  assert.ok(antes(deBea, 'href="/h/2"', 'href="/h/1"') && antes(deBea, 'href="/h/1"', 'href="/h/3"') && !sinMenu(deBea).includes('ignorad'));
  // En la publicación, el mensaje inicial queda primero y colapsado.
  assert.match(await s.texto('/h/1', ana), /<article class="post op ignorado" id="p1"><details>/);
});

test('lo que viene de algo ignorado no cuenta como nuevo en Respuestas y va al final', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  const cami = await s.entrar('cami');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'troleo-de-bea' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: cami, datos: { cuerpo: 'aporte-de-cami' } });
  assert.ok((await s.texto('/', ana)).includes('aria-label="Respuestas (2 nuevas)"'));

  await ignorar(s, ana, 2, { autor: '1' });
  assert.ok((await s.texto('/', ana)).includes('aria-label="Respuestas (1 nuevas)"'));
  const respuestas = await s.texto('/respuestas', ana);
  assert.ok(antes(respuestas, 'aporte-de-cami', 'class="separador-ignorados"') && antes(respuestas, 'class="separador-ignorados"', 'troleo-de-bea'));
  assert.match(respuestas, /<li class="ignorado"><details><summary><a href="\/h\/1#p2">/);
});

test('búsqueda, Guardados y Donde participaste: lo ignorado al final', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Primera', cuerpo: 'palabraclave uno' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Segunda', cuerpo: 'palabraclave dos' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'palabraclave de ana' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: ana, datos: { cuerpo: 'otra de ana' } });
  await s.pedir('/h/2/guardar', { sesion: ana, datos: {} });
  s.avanzar(1);
  await s.pedir('/h/1/guardar', { sesion: ana, datos: {} });

  // Sin ignorar: lo último guardado y donde escribió último, primero.
  assert.ok(antes(await s.texto('/guardados', ana), 'href="/h/1"', 'href="/h/2"'));
  assert.ok(antes(await s.texto('/respuestas', ana), 'href="/h/2"', 'href="/h/1"'));

  await ignorar(s, ana, 1, { hilo: '1' });
  const guardados = await s.texto('/guardados', ana);
  assert.ok(antes(guardados, 'href="/h/2"', 'class="separador-ignorados"') && antes(guardados, 'class="separador-ignorados"', 'href="/h/1"'));
  assert.match(guardados, /<li class="ignorado"><a href="\/h\/1">/);
  assert.ok(antes(await s.texto('/respuestas', ana), 'href="/h/2"', 'href="/h/1"'));

  const buscar = await s.texto('/buscar?q=palabraclave', ana);
  assert.ok(antes(buscar, 'href="/h/2#p2"', 'class="separador-ignorados"'));
  assert.ok(antes(buscar, 'class="separador-ignorados"', 'href="/h/1#p1"') && antes(buscar, 'class="separador-ignorados"', 'href="/h/1#p3"'));
  assert.ok(!sinMenu(await s.texto('/buscar?q=palabraclave', bea)).includes('ignorado'));
});

test('versión texto con sesión: lo ignorado al final, solo el título o la cabecera', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Ignorable', cuerpo: 'texto-ignorable' } });
  s.avanzar(601);
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Normal', cuerpo: 'texto-normal' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: ana, datos: { cuerpo: 'de-ana' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: bea, datos: { cuerpo: 'respuesta-ignorada' } });
  await ignorar(s, ana, 1, { hilo: '1' });
  await ignorar(s, ana, 4, { mensaje: '1' });

  const portada = await s.texto('/index.txt', ana);
  assert.ok(antes(portada, '[Cultura] Normal', '1 publicación ignorada.'));
  assert.ok(antes(portada, '1 publicación ignorada', '[Ignorada] [Cultura] Ignorable'));
  assert.ok(!portada.includes('texto-ignorable'));
  const hilo = await s.texto('/h/2.txt', ana);
  assert.ok(antes(hilo, 'de-ana', '1 mensaje ignorado.'));
  assert.match(hilo, /No\.4 · ID [\w-]{8} · .* · ignorado/);
  assert.ok(!hilo.includes('respuesta-ignorada'));
  // Sin sesión, como siempre.
  assert.ok((await s.texto('/h/2.txt')).includes('respuesta-ignorada'));
});

test('lo nuevo en vivo: el último es el más nuevo aunque lo ignorado vaya al final', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'dos' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'tres' } });
  await ignorar(s, ana, 3, { mensaje: '1' });
  assert.ok((await s.texto('/h/1', ana)).includes('data-ultimo="3"'));
  const r = await (await s.pedir('/h/1/nuevos?desde=1', { sesion: ana })).json();
  assert.equal(r.ultimo, 3);
});

test('author_id: los mensajes nuevos lo traen; al arrancar se completan los que falten', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  const id = s.db.prepare('SELECT author_id FROM posts WHERE id = 1').get().author_id;
  assert.ok((await s.texto('/h/1')).includes(`ID ${id}`));

  // La migración: una base con mensajes sin author_id (de antes de la columna).
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, identidad, created_at) VALUES (7, 'google:x', 0)").run();
  db.prepare("INSERT INTO threads (id, board, subject, created_at, bumped_at) VALUES (5, 'cultura', 'x', 0, 0)").run();
  db.prepare("INSERT INTO posts (id, thread_id, user_id, body, status, created_at) VALUES (9, 5, 7, 'x', 'published', 0)").run();
  const autorDe = (u, h) => `${u}-${h}`;
  assert.equal(completarAutores(db, autorDe), 1);
  assert.equal(db.prepare('SELECT author_id FROM posts').get().author_id, '7-5');
  assert.equal(completarAutores(db, autorDe), 0, 'no repite');
});

test('borrar la cuenta borra lo que ignoraba, y la privacidad lo cuenta', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: bea, datos: { asunto: 'Tema', cuerpo: 'arranque' } });
  await ignorar(s, ana, 1, { hilo: '1', autor: '1' });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 2);
  await s.pedir('/cuenta/borrar', { sesion: ana, datos: { confirmar: '1' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
  assert.ok((await s.texto('/privacidad')).includes('Lo que ignorás'));
});

test('más comentadas: bloque en la portada con abiertas y archivadas, y /top con filtros', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Lecturas', cuerpo: 'qué leen' } });
  s.avanzar(700);
  await s.pedir('/b/juegos/hilo', { sesion: ana, datos: { asunto: 'Balatro', cuerpo: 'adicto' } });
  s.avanzar(700);
  await s.pedir('/b/musica/hilo', { sesion: ana, datos: { asunto: 'Sin respuestas', cuerpo: 'nadie' } });
  for (let i = 0; i < 3; i++) {
    s.avanzar(40);
    await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: `libro ${i}` } });
  }
  s.avanzar(40);
  await s.pedir('/h/2/responder', { sesion: bea, datos: { cuerpo: 'yo también' } });
  s.db.prepare('UPDATE threads SET archived = 1 WHERE id = 2').run();

  // Portada: las dos listas, con radios para cambiar sin JavaScript; las sin respuestas no entran.
  const portada = await s.texto('/');
  const bloque = portada.slice(portada.indexOf('class="ficha mas-comentadas"'), portada.indexOf('</aside>'));
  assert.ok(bloque.includes('id="top-abiertas" checked') && bloque.includes('for="top-archivadas"'));
  const abiertas = bloque.slice(bloque.indexOf('de-abiertas'), bloque.indexOf('de-archivadas'));
  const archivadas = bloque.slice(bloque.indexOf('de-archivadas'));
  assert.ok(abiertas.includes('Lecturas') && !abiertas.includes('Balatro'));
  assert.ok(archivadas.includes('Balatro') && !archivadas.includes('Lecturas'));
  assert.ok(!bloque.includes('Sin respuestas'));

  // /top: por respuestas, con estado y sección; el período cuenta desde que se abrió.
  const top = await s.texto('/top');
  assert.ok(top.indexOf('Lecturas') < top.indexOf('Balatro') && !top.includes('>Sin respuestas<'));
  assert.ok(top.includes('archivada') && top.includes('R: 3'));
  assert.ok(!top.includes('class="paginas"'), 'solo las primeras 25, sin páginas');
  assert.ok(!(await s.texto('/top?estado=abiertas')).includes('Balatro'));
  assert.ok(!(await s.texto('/top?seccion=juegos')).includes('>Lecturas<'));
  s.avanzar(8 * 86400);
  assert.ok((await s.texto('/top?periodo=semana')).includes('No hay publicaciones con respuestas'));
  assert.ok((await s.texto('/top?periodo=mes')).includes('Lecturas'));
  // Gemini y .txt comparten ranking, filtros y límites con la web.
  const { aGemtext } = await import('../src/documentos.js');
  const gem = (query = {}, user = null) => aGemtext(s.documento('/top', query, user), { baseUrl: 'http://prueba' });
  const ranking = gem();
  assert.ok(ranking.indexOf('=> /h/1 Lecturas (3 respuestas)') < ranking.indexOf('=> /h/2 Balatro (1 respuesta)'));
  assert.ok(!ranking.includes('Sin respuestas') && ranking.includes('archivada'));
  assert.ok(!gem({ estado: 'abiertas' }).includes('Balatro'));
  assert.ok(!gem({ seccion: 'juegos' }).includes('Lecturas'));
  assert.ok(gem({ periodo: 'semana' }).includes('No hay publicaciones con respuestas'));
  assert.ok(gem({ estado: 'invalido', periodo: '__proto__', seccion: 'invalida' }).includes('Lecturas'));
  assert.ok(gem({ estado: 'archivadas', seccion: 'juegos' }).includes('=> /top?estado=archivadas&periodo=mes&seccion=juegos Último mes'));
  assert.ok((await s.texto('/top.txt?estado=abiertas')).includes('/h/1.txt'));
  assert.ok(!(await s.texto('/top.txt?estado=abiertas')).includes('/h/2.txt'));
  const inicioGem = aGemtext(s.documento('/'), { baseUrl: 'http://prueba' });
  assert.ok(inicioGem.includes('## Más comentadas\n\n### Abiertas'));
  assert.ok(inicioGem.includes('### Archivadas\n=> /h/2 Balatro'));
  const beaId = s.db.prepare("SELECT user_id FROM posts WHERE body = 'libro 0'").get().user_id;
  s.db.prepare("INSERT INTO ignorados (user_id, entity_type, entity_id, ignored_at) VALUES (?, 'hilo', '1', 0)").run(beaId);
  const ignorado = gem({}, { id: beaId });
  assert.ok(ignorado.indexOf('=> /h/2 Balatro') < ignorado.indexOf('=> /h/1 [Ignorada] Lecturas'));
  assert.ok(!gem().includes('[Ignorada]'), 'lo ignorado solo afecta a su cuenta');
  // Lo oculto no aparece; un filtro raro vuelve al default; solo la página sin filtros se indexa.
  s.db.prepare('UPDATE threads SET visible = 0 WHERE id = 1').run();
  assert.ok(!(await s.texto('/top?estado=cualquiera')).includes('>Lecturas<'));
  assert.ok(!gem().includes('Lecturas'));
  assert.ok((await s.texto('/top?estado=abiertas')).includes('noindex'));
  assert.ok(!(await s.texto('/top')).includes('noindex'));
});

test('guardar e ignorar desde la ficha, sin entrar a la publicación', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Cine', cuerpo: 'qué ven' } });
  // Sin sesión no hay botones; con sesión, el marcador vacío. A la propia no se le ofrece ignorar.
  assert.ok(!(await s.texto('/')).includes('action="/h/1/guardar"'));
  const deAna = await s.texto('/', ana);
  assert.ok(deAna.includes('action="/h/1/guardar"') && !deAna.includes('action="/h/1/ignorar"'));
  let deBea = await s.texto('/b/cultura', bea);
  assert.ok(deBea.includes('action="/h/1/ignorar"') && deBea.includes('aria-label="Guardar"'));

  // Guardar vuelve al listado y el marcador queda lleno; tocarlo de nuevo lo saca.
  let r = await s.pedir('/h/1/guardar', { sesion: bea, datos: { volver: '/b/cultura?pagina=1' } });
  assert.equal(r.headers.get('location'), '/b/cultura?pagina=1');
  deBea = await s.texto('/b/cultura', bea);
  assert.ok(deBea.includes('Guardada: tocá para sacarla') && deBea.includes('name="quitar" value="1"'));
  await s.pedir('/h/1/guardar', { sesion: bea, datos: { quitar: '1', volver: '/b/cultura' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM guardados').get().n, 0);
  // Desde la publicación sigue volviendo a la publicación; un volver de afuera cae en la portada.
  assert.equal((await s.pedir('/h/1/guardar', { sesion: bea, datos: {} })).headers.get('location'), '/h/1');
  assert.equal((await s.pedir('/h/1/guardar', { sesion: bea, datos: { volver: '//evil.com' } })).headers.get('location'), '/');

  // Ignorar desde la ficha: solo la publicación (no al autor), y se deshace igual.
  r = await s.pedir('/h/1/ignorar', { sesion: bea, datos: { volver: '/' } });
  assert.equal(r.headers.get('location'), '/');
  assert.deepEqual(s.db.prepare('SELECT entity_type, entity_id FROM ignorados').all().map((x) => ({ ...x })), [{ entity_type: 'hilo', entity_id: '1' }]);
  assert.ok((await s.texto('/', bea)).includes('ficha ignorado'));
  assert.ok(!(await s.texto('/', ana)).includes('ficha ignorado'), 'no afecta a otras cuentas');
  await s.pedir('/h/1/ignorar', { sesion: bea, datos: { quitar: '1', volver: '/' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
  // La propia no se ignora; sin CSRF no pasa nada.
  await s.pedir('/h/1/ignorar', { sesion: ana, datos: { volver: '/' } });
  await s.pedir('/h/1/ignorar', { cookie: bea.cookie, datos: { volver: '/' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 0);
  // En la vista lista también están.
  assert.ok((await s.texto('/?vista=lista', bea)).includes('action="/h/1/ignorar"'));
});

test('secciones: barra agrupada a lo 4chan, índice con cantidades y las nuevas andan', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/actualidad/hilo', { sesion: ana, datos: { asunto: 'Elecciones', cuerpo: 'qué onda' } });
  const portada = await s.texto('/b/actualidad');
  // Barra de escritorio (2026-10-31): sólo las 4 categorías principales y el índice; en una subsección se marca
  // su categoría. Se sigue pudiendo publicar en todas.
  const barra = portada.match(/<nav class="secciones"[\s\S]*?<\/nav>/)[0];
  assert.equal(barra.match(/class="madre/g).length, 4);
  assert.ok(barra.includes('[<a href="/b/vida-real" class="madre activa">Vida real</a>]') && barra.includes('href="/secciones"'));
  assert.ok(!barra.includes('/b/actualidad') && !barra.includes('/b/txt'));
  assert.ok((await s.texto('/b/vida-real')).includes('<a href="/b/vida-real" class="madre activa" aria-current="page">Vida real</a>'));
  assert.ok((await s.texto('/', ana)).includes('<optgroup label="Vida real">'));
  // La línea de "pseudoanónimo y moderado" ya no está en la portada; sí en el índice, con el link a las normas.
  assert.ok(!(await s.texto('/')).includes('Pseudoanónimo y moderado'));
  const indice = await s.texto('/secciones');
  assert.ok(indice.includes('Pseudoanónimo y moderado') && indice.includes('href="/normas"'));
  assert.match(indice, /href="\/b\/actualidad">Actualidad<\/a> <span class="cod">\/act\/<\/span> <span class="n">· 1<\/span>/);
  assert.ok(indice.includes('<h2>El foro</h2>') && indice.includes('href="/top"'));
  assert.ok((await s.texto('/sitemap.xml')).includes('/secciones'));
  // El índice de texto/Gemini conserva grupos, descripciones y cantidades, sin contar lo oculto.
  const { aGemtext } = await import('../src/documentos.js');
  const gem = () => aGemtext(s.documento('/secciones'), { baseUrl: 'http://prueba' });
  assert.ok(gem().includes('### Vida real\n=> /b/vida-real'));
  assert.ok(gem().includes('=> /b/actualidad Actualidad · /act/ · 1 publicación\nPolítica, noticias y el país.'));
  assert.ok(gem().includes('### El foro'));
  assert.ok((await s.texto('/secciones.txt')).includes('Actualidad · /act/ · 1 publicación'));
  const terminal = await fetch(s.base + '/secciones', { headers: { 'user-agent': 'curl/8.0' } });
  assert.match(terminal.headers.get('content-type'), /text\/plain/);
  assert.ok((await terminal.text()).includes('Actualidad · /act/ · 1 publicación'));
  s.db.prepare('UPDATE threads SET visible = 0 WHERE id = 1').run();
  assert.ok(gem().includes('Actualidad · /act/ · 0 publicaciones'));
  // Arriba sólo acciones (2026-10-31): sin los íconos de Más comentadas y Estadísticas (están en la barra y en el pie),
  // y catálogo/lista en la cabecera sólo donde hay un listado.
  const cab = (h) => h.match(/<header class="cabecera">[\s\S]*?<\/header>/)[0];
  assert.ok(!cab(indice).includes('top-icono') && !cab(indice).includes('href="/estadisticas"'));
  assert.ok(!cab(indice).includes('class="vistas"'), 'en el índice no hay listado');
  assert.ok(cab(portada).includes('class="vistas"') && cab(await s.texto('/')).includes('class="vistas"'));
  assert.ok(cab(await s.texto('/b/actualidad/archivo')).includes('href="/vista?v=lista&amp;volver=%2Fb%2Factualidad%2Farchivo"'));
  assert.ok(!(await s.texto('/')).match(/<\/header>[\s\S]*class="vistas"/), 'ya no va debajo de Publicar');
  assert.ok((await s.texto('/')).includes('href="/estadisticas"'), 'Estadísticas sigue en el pie');
});

test('peso neto en Más comentadas: público, en kilos, también en .txt; sólo cuenta lo publicado y visible', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Kilos', cuerpo: 'x'.repeat(4000) } });
  for (let i = 0; i < 3; i++) { s.avanzar(31); await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: `${i}`.repeat(3000) } }); }
  // 13.000 caracteres = 0,013 kilos → con una decimal, 0.
  const web = await s.texto('/top');
  assert.match(web, /<p class="peso-neto"><strong>0 kilos<\/strong>/);
  assert.ok((await s.texto('/top.txt')).includes('Peso neto acumulado: 0 kilos'));
  // Lo oculto no cuenta; y se guarda 10 minutos.
  s.db.prepare("UPDATE posts SET body = ? WHERE id = 1").run('y'.repeat(2_600_000));
  assert.match(await s.texto('/top'), /0 kilos/, 'todavía el valor guardado');
  s.avanzar(11 * 60);
  assert.match(await s.texto('/top'), /2,6 kilos/);
  s.db.prepare('UPDATE threads SET visible = 0 WHERE id = 1').run();
  s.avanzar(11 * 60);
  assert.match(await s.texto('/top'), /<strong>0 kilos/);
});

test('Ignorados: lista lo que ignora la cuenta (solo la suya), deja de ignorar y no muestra lo que retiró un mod', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  assert.equal((await s.pedir('/ignorados')).headers.get('location'), '/entrar');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Tema de ana', cuerpo: 'arranque' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'mensaje-de-bea' } });
  s.avanzar(31);
  await s.pedir('/b/juegos/hilo', { sesion: bea, datos: { asunto: 'Tema de bea', cuerpo: 'otro' } });
  await ignorar(s, ana, 2, { mensaje: '1', autor: '1' });
  await ignorar(s, ana, 3, { hilo: '1' });

  const pagina = await s.texto('/ignorados', ana);
  assert.ok(pagina.includes('<strong>Publicación:</strong> <a href="/h/2">Tema de bea</a>'));
  assert.ok(pagina.includes('<a href="/h/1#p2">No.2</a> en <a href="/h/1">Tema de ana</a>'));
  assert.ok(pagina.includes('mensaje-de-bea'), 'extracto del mensaje ignorado');
  assert.match(pagina, /<strong>Autor:<\/strong> ID [A-Za-z0-9_-]{8} en <a href="\/h\/1">Tema de ana<\/a>/);
  assert.ok((await s.texto('/ignorados', bea)).includes('No estás ignorando nada.'));

  // Lo que retiró un mod no vuelve a aparecer en el extracto.
  s.db.prepare("UPDATE posts SET status = 'removed' WHERE id = 2").run();
  assert.ok(!(await s.texto('/ignorados', ana)).includes('mensaje-de-bea'));

  // Dejar de ignorar: con CSRF, sólo lo propio.
  assert.equal((await s.pedir('/ignorados/quitar', { cookie: ana.cookie, datos: { tipo: 'hilo', id: '2' } })).status, 403);
  await s.pedir('/ignorados/quitar', { sesion: bea, datos: { tipo: 'hilo', id: '2' } });
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM ignorados WHERE entity_type = 'hilo'").get().n, 1, 'bea no toca lo de ana');
  const r = await s.pedir('/ignorados/quitar', { sesion: ana, datos: { tipo: 'hilo', id: '2' } });
  assert.equal(r.headers.get('location'), '/ignorados');
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM ignorados WHERE entity_type = 'hilo'").get().n, 0);
  await s.pedir('/ignorados/quitar', { sesion: ana, datos: { tipo: 'cualquiera', id: '1' } });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM ignorados').get().n, 2);
  // En los menús de la cuenta y en Mi cuenta.
  const cuenta = await s.texto('/cuenta', ana);
  assert.ok(cuenta.includes('href="/ignorados"') && cuenta.includes('href="/mios"'));
});

test('Mis posteos: las publicaciones que abrió la cuenta, y aparte todos sus mensajes', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Primera de ana', cuerpo: 'uno' } });
  s.avanzar(31);
  await s.pedir('/b/juegos/hilo', { sesion: bea, datos: { asunto: 'De bea', cuerpo: 'dos' } });
  s.avanzar(31);
  await s.pedir('/h/2/responder', { sesion: ana, datos: { cuerpo: 'respuesta-de-ana' } });
  s.avanzar(3600);   // hay un mínimo entre dos publicaciones nuevas de la misma cuenta
  await s.pedir('/b/juegos/hilo', { sesion: ana, datos: { asunto: 'Segunda de ana', cuerpo: 'tres' } });
  const p = await s.texto('/mios', ana);
  assert.ok(p.includes('<h1>Mi cuenta</h1>') && p.includes('<a href="/mios" aria-current="true">Posteos</a>'));
  assert.ok(p.includes('Publicaciones que abriste (2)') && p.includes('Todos tus mensajes (3)'));
  assert.ok(p.indexOf('Segunda de ana') < p.indexOf('Primera de ana'));
  assert.ok(!p.includes('De bea') && !p.includes('respuesta-de-ana'));
  assert.ok((await s.texto('/mios?ver=mensajes', ana)).includes('respuesta-de-ana'));
  assert.ok((await s.texto('/cuenta', ana)).includes('href="/mios">Mis posteos</a>'));
});

test('menú Cuenta (opción C, 2026-10-31): sólo lo personal; Más comentadas y HORDA en la barra; Mi cuenta con pestañas', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const portada = await s.texto('/', ana);
  const menu = portada.match(/<details class="menu-cab">[\s\S]*?<\/details>/)[0];
  assert.ok(menu.includes('aria-label="Cuenta"'));
  assert.deepEqual([...menu.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => m[2]), ['Mis posteos', 'Guardados', 'Ignorados', 'Ajustes']);
  assert.ok(menu.includes('action="/salir"') && !menu.includes('/normas') && !menu.includes('/formato') && !menu.includes('/top'));
  const barra = portada.match(/<nav class="secciones"[\s\S]*?<\/nav>/)[0];
  assert.ok(barra.includes('[<a href="/top">más comentadas</a>]') && barra.includes('[<a href="/horda">horda</a>]'));
  assert.ok(portada.includes('<footer class="pie">') && /<footer[\s\S]*href="\/normas"[\s\S]*href="\/formato"/.test(portada), 'Normas y Formato siguen en el pie');
  // Las cuatro páginas comparten el encabezado con pestañas.
  for (const [ruta, nombre] of [['/mios', 'Posteos'], ['/guardados', 'Guardados'], ['/ignorados', 'Ignorados'], ['/cuenta', 'Ajustes']]) {
    const h = await s.texto(ruta, ana);
    assert.ok(h.includes('<h1>Mi cuenta</h1>') && h.includes(`<a href="${ruta}" aria-current="true">${nombre}</a>`), ruta);
  }
  // Sin sesión no hay menú de cuenta (queda Entrar).
  const anon = await s.texto('/');
  assert.ok(!anon.includes('class="menu-cab"') && anon.includes('href="/entrar">Entrar</a>'));
});

test('Mis posteos, todos los mensajes: los propios, más nuevos primero, en revisión marcados, sin borrados ni ocultos, de a 50', async (t) => {
  const s = await montar();
  t.after(s.cerrar);
  const ana = await s.entrar('ana');
  const bea = await s.entrar('bea');
  assert.equal((await s.pedir('/mios')).headers.get('location'), '/entrar');
  await s.pedir('/b/cultura/hilo', { sesion: ana, datos: { asunto: 'Abierta por ana', cuerpo: 'primero-de-ana' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: bea, datos: { cuerpo: 'de-bea' } });
  s.avanzar(31);
  await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: 'segundo-de-ana' } });
  const pagina = await s.texto('/mios?ver=mensajes', ana);
  assert.ok(pagina.includes('Todos tus mensajes (2)'));
  assert.ok(pagina.indexOf('segundo-de-ana') < pagina.indexOf('primero-de-ana'), 'más nuevos primero');
  assert.ok(!pagina.includes('de-bea'));
  assert.ok(pagina.includes('href="/h/1#p3"') && pagina.includes('abriste esta publicación'));
  s.db.prepare("UPDATE posts SET status = 'queued' WHERE id = 3").run();
  assert.ok((await s.texto('/mios?ver=mensajes', ana)).includes('en revisión'));
  s.db.prepare("UPDATE posts SET status = 'removed' WHERE id = 3").run();
  assert.ok(!(await s.texto('/mios?ver=mensajes', ana)).includes('segundo-de-ana'));
  // De a 50 por página.
  for (let i = 0; i < 55; i++) { s.avanzar(31); await s.pedir('/h/1/responder', { sesion: ana, datos: { cuerpo: `numero-${i}-fin` } }); }
  const p1 = await s.texto('/mios?ver=mensajes', ana), p2 = await s.texto('/mios?ver=mensajes&pagina=2', ana);
  assert.ok(p1.includes('numero-54-fin') && !p1.includes('numero-4-fin') && p2.includes('numero-4-fin') && p2.includes('primero-de-ana'));
  assert.ok((await s.texto('/mios?ver=mensajes&pagina=99', ana)).includes('primero-de-ana'), 'una página de más va a la última');
});
