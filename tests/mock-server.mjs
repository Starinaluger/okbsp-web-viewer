// Проверка без Яндекса: node tests/mock-server.mjs → http://localhost:8137/
// Отдаёт страницу, подставной вход и вымышленный Диск. Слушает только этот компьютер.
import { readFile } from 'node:fs/promises';
import http from 'node:http';

const root = new URL('../', import.meta.url);
const PORT = Number(process.env.DEMO_PORT || 8137);
const home = 'C:\\Users\\Demo\\YandexDisk\\Work\\Кронштейн';
const json = JSON.stringify({
  version: 2, stamp: '02.12.2026 09:10:41', folder: home + '\\Сборка', home, place: 'Сборка', root: 'Кронштейн.a3d',
  rows: [
    { id: 0, parent: null, name: 'Кронштейн настенный', mark: 'ОКБСП.402000.000', type: 'Сборка', qty: 1, pdf: ['Кронштейн СБ.pdf', 'Кронштейн СП.pdf'] },
    { id: 1, parent: 0, name: 'Рама', mark: 'ОКБСП.402000.100', type: 'Сборка', qty: 1, pdf: [] },
    { id: 2, parent: 1, name: 'Основание', mark: 'ОКБСП.402000.101', type: 'Деталь', qty: 1, pdf: ['Основание №1 #2.pdf'] },
    { id: 3, parent: 0, name: 'Ребро', mark: 'ОКБСП.402000.002', type: 'Деталь', qty: 2.5, pdf: ['C:\\Users\\Demo\\YandexDisk\\Work\\Общие\\Ребро.pdf'] },
    { id: 4, parent: 0, name: 'Крышка', mark: '', type: 'Деталь', qty: 1, pdf: ['D:\\Архив\\Крышка.pdf'] },
    { id: 5, parent: 0, name: 'Скрытая', mark: '', type: 'Деталь', qty: 1, excluded: true, pdf: [] },
  ],
});
const TREE = '/Work/Кронштейн/Кронштейн · структура ОКБСП.json';
const files = new Set([TREE, '/Work/Кронштейн/Сборка/Кронштейн СБ.pdf', '/Work/Кронштейн/Сборка/Кронштейн СП.pdf',
  '/Work/Кронштейн/Сборка/Основание №1 #2.pdf', '/Work/Общие/Ребро.pdf']);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };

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
  const u = new URL(q.url, `http://localhost:${PORT}`);
  const send = (code, type, body) => { s.writeHead(code, { 'Content-Type': type + '; charset=utf-8' }); s.end(body); };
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
    return path === TREE ? send(200, 'application/json', json) : send(200, 'text/plain', 'PDF: ' + path);
  }
  const name = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
  if (!/^(index\.html|app\.css|js\/\w+\.js)$/.test(name)) return send(404, 'text/plain', '');
  try { send(200, types[name.split('.').pop()], await readFile(new URL(name, root))); } catch { send(404, 'text/plain', ''); }
}).listen(PORT, 'localhost', () => console.log(`http://localhost:${PORT}/`));
