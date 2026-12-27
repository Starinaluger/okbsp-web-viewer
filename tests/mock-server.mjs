// Проверка без Яндекса: node tests/mock-server.mjs → http://localhost:8137/
// Отдаёт страницу, подставной вход и вымышленный Диск. Слушает только этот компьютер.
// DEMO_DISK=C:\Users\…\YandexDisk показывает вместо него настоящую папку, только чтение.
import { readdir, readFile, realpath } from 'node:fs/promises';
import http from 'node:http';
import { join, sep } from 'node:path';

const root = new URL('../', import.meta.url);
const PORT = Number(process.env.DEMO_PORT || 8137);
const home = 'C:\\Users\\Demo\\YandexDisk\\Work\\Кронштейн';
const json = JSON.stringify({
  version: 2, stamp: '02.12.2026 09:10:41', folder: home + '\\Сборка', home, place: 'Сборка', root: 'Кронштейн.a3d',
  rows: [
    { id: 0, parent: null, name: 'Кронштейн настенный', mark: 'ОКБСП.402000.000', type: 'Сборка', qty: 1, file: 'Кронштейн.a3d', docs: ['Кронштейн.cdw'], pdf: ['Кронштейн СП.pdf', 'ОКБСП.402000.000СБ Кронштейн.pdf'] },
    { id: 1, parent: 0, name: 'Рама', mark: 'ОКБСП.402000.100', type: 'Сборка', qty: 1, file: 'Рама.a3d', docs: ['Рама.cdw'], pdf: [] },
    { id: 2, parent: 1, name: 'Основание', mark: 'ОКБСП.402000.101', type: 'Деталь', qty: 1, file: 'Основание.m3d', docs: ['Основание.cdw'], pdf: ['Основание №1 #2.pdf'] },
    { id: 6, parent: 1, name: 'Клей', mark: '', type: 'Деталь', qty: 1, file: '', docs: [], pdf: [] },
    { id: 7, parent: 1, name: 'Винт М3', mark: '', type: 'Крепёж', qty: 12, file: '', docs: [], pdf: [] },
    { id: 3, parent: 0, name: 'Ребро', mark: 'ОКБСП.402000.002', type: 'Деталь', qty: 2.5, pdf: ['C:\\Users\\Demo\\YandexDisk\\Work\\Общие\\Ребро.pdf'] },
    { id: 4, parent: 0, name: 'Крышка', mark: '', type: 'Деталь', qty: 1, pdf: ['D:\\Архив\\Крышка.pdf'] },
    { id: 5, parent: 0, name: 'Скрытая', mark: '', type: 'Деталь', qty: 1, excluded: true, pdf: [] },
  ],
});
const TREE = '/Work/Кронштейн/Кронштейн · структура ОКБСП.json';
const files = new Set([TREE, '/Work/Кронштейн/Сборка/ОКБСП.402000.000СБ Кронштейн.pdf', '/Work/Кронштейн/Сборка/Кронштейн СП.pdf',
  '/Work/Кронштейн/Сборка/Основание №1 #2.pdf', '/Work/Общие/Ребро.pdf']);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm' };

/** Простой PDF: рамка, сетка тонких линий и надписи. */
function samplePdf(sheets) {
  const kids = Array.from({ length: sheets }, (_, i) => `${4 + i * 2} 0 R`).join(' ');
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${sheets}/Kids[${kids}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  for (let i = 1; i <= sheets; i++) {
    const lines = Array.from({ length: 40 }, (_, n) => `${40 + n * 19} 40 m ${40 + n * 19} 300 l S`).join('\n');
    const text = `2 w 20 20 802 555 re S 0.3 w ${lines} BT /F1 48 Tf 60 480 Td (DEMO SHEET ${i}) Tj ET BT /F1 4 Tf 700 40 Td (small text 0123456789) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</Font<</F1 3 0 R>>>>/Contents ${3 + i * 2} 0 R>>`,
      `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  let pdf = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const xref = pdf.length;
  pdf += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n` + at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('');
  return pdf + `trailer<</Size ${at.length + 1}/Root 1 0 R>>startxref\n${xref}\n%%EOF`;
}

const disk = process.env.DEMO_DISK ? await realpath(process.env.DEMO_DISK) : null;
/** Путь внутри DEMO_DISK или ошибка, если он ведёт наружу. */
async function local(path) {
  const p = await realpath(join(disk, path));
  if (p !== disk && !p.startsWith(disk + sep)) throw new Error('outside');
  return p;
}

function listing(dir) {
  const base = dir === '/' ? '/' : dir + '/';
  const found = new Map();
  for (const f of files) if (f.startsWith(base)) {
    const [name, ...rest] = f.slice(base.length).split('/');
    found.set(name, { name, type: rest.length ? 'dir' : 'file' });
  }
  return found.size ? [...found.values()] : null;
}

http.createServer(async (q, s) => {
  if (q.headers.host !== `localhost:${PORT}`) { s.writeHead(403); return s.end(); }
  const u = new URL(q.url, `http://localhost:${PORT}`);
  const send = (code, type, body) => { s.writeHead(code, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type }); s.end(body); };
  const reply = (code, o) => send(code, 'application/json', JSON.stringify(o));
  if (u.pathname === '/oauth') {
    const to = u.searchParams.get('redirect_uri');
    if (to !== `http://localhost:${PORT}/`) return reply(400, {});
    s.writeHead(302, { Location: to + '#' + new URLSearchParams({ access_token: 'demo', state: u.searchParams.get('state') }) });
    return s.end();
  }
  if (u.pathname === '/js/config.js')
    return send(200, 'text/javascript', "export const CLIENT_ID='demo';export const OAUTH='/oauth';export const API='/api';");
  if (u.pathname.startsWith('/api/')) {
    if (q.headers.authorization !== 'OAuth demo') return reply(401, {});
    const path = u.searchParams.get('path').replace(/^disk:/, '');
    if (disk) try {
      const p = await local(path);
      if (u.pathname === '/api/resources/download') return reply(200, { href: '/file?' + new URLSearchParams({ path }) });
      const all = (await readdir(p, { withFileTypes: true })).filter(d => d.isDirectory() || d.isFile());
      const from = Number(u.searchParams.get('offset'));
      return reply(200, { _embedded: { total: all.length, items: all.slice(from, from + 500).map(d => ({ name: d.name, type: d.isDirectory() ? 'dir' : 'file' })) } });
    } catch { return reply(404, {}); }
    if (u.pathname === '/api/resources/download')
      return files.has(path) ? reply(200, { href: '/file?' + new URLSearchParams({ path }) }) : reply(404, {});
    const all = listing(path);
    if (!all) return reply(404, {});
    // Страницы по 1 элементу, чтобы проверялась догрузка списка.
    const at = Number(u.searchParams.get('offset'));
    return reply(200, { _embedded: { total: all.length, items: all.slice(at, at + 1) } });
  }
  if (u.pathname === '/file') {
    const path = u.searchParams.get('path');
    if (disk) try { return send(200, path.endsWith('.pdf') ? 'application/pdf' : 'application/json', await readFile(await local(path))); } catch { return reply(404, {}); }
    return path === TREE ? send(200, 'application/json', json) : path.endsWith('СП.pdf') ? send(200, 'application/pdf', 'broken') : send(200, 'application/pdf', samplePdf(3));
  }
  const name = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
  if (!/^(index\.html|app\.css|js\/\w+\.js|vendor\/pdfjs\/([\w-]+\/)?[\w.-]+)$/.test(name)) return send(404, 'text/plain', '');
  try { send(200, types[name.split('.').pop()] ?? 'application/octet-stream', await readFile(new URL(name, root))); } catch { send(404, 'text/plain', ''); }
}).listen(PORT, 'localhost', () => console.log(`http://localhost:${PORT}/`));
