import * as disk from './disk.js';
import { childrenOf, diskPaths, fmtQty, isTreeFile, parse, SUFFIX } from './tree.js';

const LAST = 'okbsp.last';
const main = document.querySelector('main');
const title = document.querySelector('h1');
const sub = document.querySelector('#sub');
const back = document.querySelector('#back');
const exit = document.querySelector('#exit');
let turn = 0;

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
const head = (t, s = '') => { title.textContent = t; sub.textContent = s; };
const parentDir = p => p.slice(0, p.lastIndexOf('/')) || '/';
const baseName = p => p.slice(p.lastIndexOf('/') + 1);
const go = (kind, path) => { location.hash = `#/${kind}${encodeURI(path).replaceAll('#', '%23')}`; };

function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { className: 'toast', role: 'alert', textContent: text });
  document.body.append(t);
  setTimeout(() => t.remove(), 6000);
}

function showLogin(message = '') {
  turn++;
  back.hidden = exit.hidden = true;
  head('Проекты ОКБСП');
  const box = el('div', { className: 'center' });
  if (message) box.append(el('p', { className: 'error', textContent: message }));
  if (disk.configured()) {
    box.append(
      el('p', { textContent: 'Просмотр проектов с Яндекс Диска. Приложение только читает файлы.' }),
      el('button', { className: 'primary', textContent: 'Войти с Яндексом', onclick: disk.login }));
  } else {
    box.append(el('p', { textContent: 'Не указан ClientID в js/config.js. Как его получить, написано в README.md.' }));
  }
  main.replaceChildren(box);
}

async function route() {
  if (!disk.loggedIn()) return showLogin();
  const mine = ++turn;
  let hash;
  try { hash = decodeURIComponent(location.hash); } catch { hash = ''; }
  const [, kind, path] = hash.match(/^#\/([fp])(\/.*)$/) ?? [null, 'f', localStorage.getItem(LAST) || '/'];
  exit.hidden = false;
  back.hidden = kind === 'f' && path === '/';
  back.onclick = () => go('f', parentDir(path));
  head(kind === 'p' ? baseName(path).replace(SUFFIX, '') : path === '/' ? 'Яндекс Диск' : baseName(path));
  main.replaceChildren(el('p', { className: 'center', textContent: 'Загрузка…' }));
  try {
    const view = kind === 'p' ? await project(path) : await folder(path);
    if (mine !== turn) return;
    if (view.head) head(...view.head);
    main.replaceChildren(view.node);
    scrollTo(0, 0);
  } catch (e) {
    if (mine !== turn) return;
    if (e instanceof disk.AuthError) return showLogin(e.message);
    main.replaceChildren(el('div', { className: 'center' },
      el('p', { className: 'error', textContent: e.message }),
      el('button', { className: 'primary', textContent: 'Повторить', onclick: route })));
  }
}

async function folder(path) {
  const items = await disk.list(path);
  const join = name => (path === '/' ? '' : path) + '/' + name;
  const node = el('div');
  const line = (icon, text, note, onclick) => node.append(el('button', { className: 'line', onclick },
    el('span', { className: 'icon ' + icon, ariaHidden: 'true' }),
    el('span', { className: 'text' }, text, ...(note ? [el('small', { textContent: note })] : []))));
  for (const f of items.filter(i => i.type === 'file' && isTreeFile(i.name)))
    line('asm', f.name.normalize('NFC').replace(SUFFIX, ''), 'Открыть структуру', () => go('p', join(f.name)));
  for (const d of items.filter(i => i.type === 'dir')) line('dir', d.name, '', () => go('f', join(d.name)));
  if (!node.children.length) node.append(el('p', { className: 'center', textContent: 'Здесь нет папок и файлов структуры.' }));
  return { node };
}

async function project(path) {
  const tree = parse(await disk.readText(path));
  localStorage.setItem(LAST, parentDir(path));
  const kids = childrenOf(tree.rows);
  const toDisk = diskPaths(tree, parentDir(path));
  const node = el('div');

  function add(into, r, depth) {
    const children = kids(r.id);
    const branch = el('div', { hidden: true });
    let filled = false;
    const row = el('div', { className: 'row' });
    row.style.paddingLeft = Math.min(depth, 8) * 14 + 'px';
    const text = el('span', { className: 'text' }, r.name || r.mark,
      ...(r.mark && r.name && r.mark !== r.name ? [el('small', { textContent: r.mark })] : []));
    const toggle = open => {
      if (!filled) { filled = true; for (const c of children) add(branch, c, depth + 1); }
      branch.hidden = !open;
      name.ariaExpanded = String(open);
    };
    const name = children.length
      ? el('button', { className: 'name', onclick: () => toggle(branch.hidden) }, el('span', { className: 'arrow', ariaHidden: 'true' }), text)
      : el('div', { className: 'name' }, el('span', { className: 'arrow none' }), text);
    row.append(name);
    if (r.pdf.length) row.append(el('button', { className: 'pdf', textContent: 'PDF', ariaLabel: 'PDF: ' + (r.name || r.mark), onclick: () => choosePdf(r, toDisk) }));
    row.append(el('span', { className: 'qty', textContent: '×' + fmtQty(r.qty) }));
    into.append(row, branch);
    if (children.length) toggle(depth === 0);
  }
  for (const r of kids(null)) add(node, r, 0);
  if (!node.children.length) node.append(el('p', { className: 'center', textContent: 'В структуре нет позиций.' }));
  const root = kids(null)[0];
  return { node, head: [root?.name || baseName(path).replace(SUFFIX, ''), tree.stamp ? 'Структура от ' + tree.stamp : ''] };
}

function choosePdf(r, toDisk) {
  if (r.pdf.length === 1) return openPdf(toDisk(r.pdf[0]));
  const dialog = el('dialog', { onclose: () => dialog.remove() }, el('h2', { textContent: r.name || r.mark }));
  for (const p of r.pdf) dialog.append(el('button', {
    className: 'line', textContent: p.split(/[\\/]/).pop(),
    onclick: () => { dialog.close(); openPdf(toDisk(p)); },
  }));
  dialog.append(el('button', { className: 'line', textContent: 'Закрыть', onclick: () => dialog.close() }));
  document.body.append(dialog);
  dialog.showModal();
}

async function openPdf(path) {
  if (!path) return toast('Этот PDF лежит вне Яндекс Диска, с телефона он недоступен.');
  // Вкладка открывается сразу по нажатию, иначе браузер посчитает её всплывающим окном.
  const tab = window.open('', '_blank');
  if (!tab) return toast('Браузер не дал открыть вкладку. Разрешите всплывающие окна для этой страницы.');
  tab.opener = null;
  tab.document.body.textContent = 'Открываю PDF…';
  try {
    tab.location.replace(await disk.link(path));
  } catch (e) {
    tab.close();
    if (e instanceof disk.AuthError) showLogin(e.message);
    else toast(e.message);
  }
}

exit.onclick = () => { disk.logout(); localStorage.removeItem(LAST); history.replaceState(null, '', location.pathname); showLogin(); };
const problem = disk.finishLogin();
addEventListener('hashchange', route);
if (problem) showLogin(problem); else route();
