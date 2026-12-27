// Confere qualquer página, no computador e no celular, e responde em poucas linhas.
// Uso: NODE_PATH=$(npm root -g) node ferramentas/conferir.cjs PÁGINA [PÁGINA...] [--fotos PASTA]
// PÁGINA é um endereço https ou um arquivo .html. Só lê: não clica, não envia nada. Sai com 1 se houver 🔴.
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const args = process.argv.slice(2), f = args.indexOf('--fotos'), fotos = f >= 0 ? args.splice(f, 2)[1] : null;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
const TELAS = [['computador', { viewport: { width: 1280, height: 800 } }], ['celular', devices['iPhone 13']]];
// Arquivo local passa por um servidor só desta máquina: módulos não abrem direto do disco.
const servir = (pasta) => new Promise((ok) => { const s = http.createServer((q, r) => {
  const a = path.resolve(pasta, '.' + decodeURIComponent(q.url.split('?')[0])); if (a !== pasta && !a.startsWith(pasta + path.sep)) return r.writeHead(403).end();
  fs.readFile(a, (e, d) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TIPOS[path.extname(a)] ?? 'application/octet-stream' }).end(d))); }).listen(0, '127.0.0.1', () => ok(s)); });
const medir = (celular) => {
  const ve = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('[aria-hidden=true],[inert]'); };
  const nome = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.innerText || e.querySelector('img[alt]')?.alt || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.innerText) || '').trim();
  const quem = (e) => (e.id ? '#' + e.id : nome(e).slice(0, 24) || e.tagName.toLowerCase() + '.' + String(e.className?.baseVal ?? e.className).split(' ')[0]);
  const botoes = [...document.querySelectorAll('button,a[href],[role=button]')].filter(ve), campos = [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(ve), ids = [...document.querySelectorAll('[id]')].filter((e) => !e.closest('svg')).map((e) => e.id); // degradê repetido em desenho não atrapalha
  const passa = document.documentElement.scrollWidth - innerWidth;
  return {
    largura: passa > 1 ? { passa, quem: [...document.querySelectorAll('body *')].filter((e) => ve(e) && e.getBoundingClientRect().right > innerWidth + 1).slice(-1).map(quem) } : null,
    semNome: botoes.filter((e) => !nome(e)).map(quem), semRotulo: campos.filter((e) => !nome(e) && !e.labels?.length && !e.placeholder).map(quem),
    semAlt: [...document.images].filter((e) => ve(e) && !e.hasAttribute('alt')).map(quem), quebradas: [...document.images].filter((e) => e.complete && !e.naturalWidth && e.src).map(quem),
    // Links no meio de um texto podem ser menores; 24 px é o mínimo da WCAG 2.2.
    pequenos: celular ? botoes.filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < 24 && getComputedStyle(e).display !== 'inline'; }).map(quem) : [],
    repetidos: [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))], base: [document.title ? '' : 'título', document.documentElement.lang ? '' : 'idioma', document.querySelector('meta[name=viewport]') ? '' : 'ajuste ao celular'].filter(Boolean), vazia: !document.body.innerText.trim() && !document.querySelector('canvas,svg,img'),
  };
};
async function conferir(b, alvo) {
  const web = /^https?:/.test(alvo), arq = path.resolve(alvo), s = web ? null : await servir(path.dirname(arq)), url = web ? alvo : `http://127.0.0.1:${s.address().port}/${encodeURIComponent(path.basename(arq))}`;
  const achados = new Map(), anota = (cor, texto, tela) => achados.set(cor + texto, { cor, texto, telas: [...(achados.get(cor + texto)?.telas ?? []), tela] }); let peso = 0, tempo = 0;
  await Promise.all(TELAS.map(async ([tela, opcoes]) => {
    const c = await b.newContext({ ...opcoes, reducedMotion: 'reduce' }), p = await c.newPage(), mesma = (u) => u.startsWith(new URL(url).origin);
    p.on('pageerror', (e) => anota('🔴', `erro no código: ${e.message.split('\n')[0].slice(0, 110)}`, tela));
    p.on('response', async (r) => { if (mesma(r.url())) { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) anota('🔴', `arquivo não encontrado: ${new URL(r.url()).pathname}`, tela); else if (tela === 'computador') peso += (await r.body().catch(() => '')).length; } });
    try {
      const t = Date.now(); await p.goto(url, { waitUntil: 'load', timeout: 25000 }); if (tela === 'computador') tempo = Date.now() - t; await p.waitForTimeout(1500);
      const m = await p.evaluate(medir, tela === 'celular'), lista = (x) => `${x.length} (${[...new Set(x)].slice(0, 4).join(', ')})`;
      if (m.vazia) anota('🔴', 'a página abriu vazia', tela);
      if (m.largura) anota('🔴', `passa ${m.largura.passa} px da largura da tela${m.largura.quem.length ? `, por causa de ${m.largura.quem}` : ''}`, tela);
      if (m.quebradas.length) anota('🔴', `imagem quebrada: ${lista(m.quebradas)}`, tela);
      if (m.semNome.length) anota('🟡', `botão ou link sem nome para leitor de tela: ${lista(m.semNome)}`, tela);
      if (m.semRotulo.length) anota('🟡', `campo sem rótulo: ${lista(m.semRotulo)}`, tela);
      if (m.semAlt.length) anota('🟡', `imagem sem descrição: ${lista(m.semAlt)}`, tela);
      if (m.pequenos.length) anota('🟡', `botão pequeno demais para o dedo: ${lista(m.pequenos)}`, tela);
      if (m.repetidos.length) anota('🟡', `id repetido: ${lista(m.repetidos)}`, tela);
      if (m.base.length) anota('🟡', `falta ${m.base.join(', ')}`, tela);
      if (fotos) { fs.mkdirSync(fotos, { recursive: true }); await p.screenshot({ path: path.join(fotos, `${path.basename(alvo).replace(/\W+/g, '-') || 'pagina'}-${tela}.png`) }); }
    } catch (e) { anota('🔴', `não abriu: ${e.message.split('\n')[0].slice(0, 100)}`, tela); }
    await c.close();
  }));
  s?.close();
  const l = [...achados.values()].sort((x, y) => (x.cor === '🔴' ? 0 : 1) - (y.cor === '🔴' ? 0 : 1)), cor = l[0]?.cor ?? '🟢';
  console.log([`${cor} ${alvo} · ${(peso / 1e6).toFixed(1)} MB · abriu em ${(tempo / 1000).toFixed(1)} s`, ...l.map((x) => `   ${x.cor} ${x.texto} [${x.telas.join(' e ')}]`)].join('\n'));
  return cor === '🔴';
}
(async () => {
  if (!args.length) { console.log('Diga qual página conferir.'); process.exit(2); }
  const b = await chromium.launch(), r = []; for (const a of args) r.push(await conferir(b, a)); await b.close(); process.exit(r.some(Boolean) ? 1 : 0);
})();
