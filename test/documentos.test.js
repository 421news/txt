import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aGemtext, aTexto, docEstadisticas, docPortada, docTablon } from '../src/documentos.js';
import { boardBySlug } from '../src/config.js';

test('estadísticas: resumen público, promedios diarios, estimaciones y enlaces traducidos', () => {
  const dias = ['2027-01-01', '2027-01-02'];
  const serie = (valores) => valores.map((n, i) => ({ dia: dias[i], n }));
  const series = {
    vistas: serie([100, 200]), visitantes: serie([10, 20]), activos: serie([2, 4]),
    publicaciones: serie([3, 5]), respuestas: serie([7, 11]), nuevas: serie([1, 2]),
    costo: serie([999, 999]), vistasOrg: serie([999, 999]), tokens: serie([999, 999]),
  };
  const bloques = docEstadisticas({ siteName: 'prueba', hoy: dias[1], total: 8, desdeVisitas: dias[1], estimados: [dias[0]], series, periodo: 'siempre' });
  const gem = aGemtext(bloques, { baseUrl: 'https://prueba' });
  assert.match(gem, /Desde el principio: 2027-01-01 al 2027-01-02 \(2 días\)/);
  for (const texto of ['Visitas hoy: 200.', 'Visitantes hoy: 20.', 'Usuarios activos hoy: 4.', 'Publicaciones hoy: 5.', 'Respuestas hoy: 11.',
    'Visitas: acumulado 300 (estimado).', 'Visitantes: promedio diario 15 (estimado).', 'Usuarios activos: promedio diario 3.',
    'Publicaciones: acumulado 8.', 'Respuestas: acumulado 18.', 'Cuentas nuevas: acumulado 3.', 'Usuarios registrados: 8.']) assert.ok(gem.includes(texto), texto);
  assert.match(gem, /Se miden desde el 2027-01-02/);
  assert.match(gem, /días estimados.*2027-01-01/);
  assert.match(gem, /^=> \/estadisticas\?periodo=siempre \[Actual\] Desde siempre$/m);
  assert.doesNotMatch(gem, /999|costo|tokens|orgánico|sintético|\/mod\/|<svg|```/i);
  const txt = aTexto(bloques, { baseUrl: 'https://prueba' });
  for (const periodo of ['60', '90', 'siempre']) assert.ok(txt.includes(`/estadisticas.txt?periodo=${periodo}`));
  assert.ok(txt.includes('https://prueba/estadisticas.txt'));
  // También sin puntos en las series: no genera NaN ni Infinity.
  const vacio = aGemtext(docEstadisticas({ siteName: 'prueba', hoy: dias[1], total: 0, series: Object.fromEntries(Object.keys(series).map((k) => [k, []])) }), { baseUrl: 'https://prueba' });
  assert.match(vacio, /Todavía no hay datos de visitas medidas/);
  assert.match(vacio, /Usuarios activos: promedio diario 0\./);
  assert.doesNotMatch(vacio, /NaN|Infinity|undefined/);
});

for (const listado of ['portada', 'sección', 'archivo']) {
  test(`Gemini: acciones secundarias y separación en ${listado}`, () => {
    const opciones = { baseUrl: 'https://prueba' };
    const hilos = [
      { id: 1, board: 'cultura', subject: 'Ajena', reply_count: 0, bumped_at: 0, op_body: 'extracto ajeno', op_post_id: 10, op_user_id: 2, guardado: true },
      { id: 2, board: 'cultura', subject: 'Propia', reply_count: 0, bumped_at: 0, op_body: 'extracto propio', op_post_id: 20, op_user_id: 1, guardado: false },
    ];
    const documento = (userId) => {
      const datos = { siteName: 'prueba', hilos, pagina: 1, paginas: 1, userId };
      return listado === 'portada' ? docPortada(datos)
        : docTablon({ ...datos, board: boardBySlug('cultura'), archivo: listado === 'archivo' });
    };

    // La misma separación sirve para publicaciones normales e ignoradas (sin extracto).
    for (const ignorado of [false, true]) {
      hilos[0].ignorado = ignorado;
      const bloques = documento(1);
      const gemtext = aGemtext(bloques, opciones);
      assert.match(gemtext, /^=> \/h\/1\/guardar\/quitar ↳ Sacar de guardados$/m);
      assert.match(gemtext, /^=> \/p\/10\/ignorar ↳ Ignorar \/ dejar de ignorar\n\n=> \/h\/2 /m);
      assert.match(gemtext, /^=> \/h\/2\/guardar ↳ Guardar$/m);
      assert.ok(!gemtext.includes('/p/20/ignorar'), 'no ofrece ignorar la propia publicación');
      assert.equal(gemtext.includes('extracto ajeno'), !ignorado);
      assert.equal(gemtext.includes('[Ignorada]'), ignorado);
      if (ignorado) assert.ok(gemtext.includes('1 publicación ignorada.'));

      const texto = aTexto(bloques, opciones);
      assert.doesNotMatch(texto, /↳|\/guardar|\/ignorar/);
      assert.equal(texto.includes('extracto ajeno'), !ignorado);
      assert.equal(texto.split('·'.repeat(78)).length - 1, 1, 'solo el separador original del encabezado');
      assert.equal(texto, aTexto(documento(), opciones), 'las acciones de la cuenta no alteran el texto plano');

      const anonimo = aGemtext(documento(), opciones);
      assert.doesNotMatch(anonimo, /↳|\/guardar|\/ignorar/);
      assert.match(anonimo, ignorado ? /respuestas\)\n\n=> \/h\/2 / : /extracto ajeno\n\n=> \/h\/2 /);
    }
  });
}
