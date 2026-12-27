import * as disk from './disk.js';
import { openViewer } from './pdf.js';
import { childrenOf, diskPaths, fmtQty, isTreeFile, mainPdf, matcher, modelLabel, parse, pdfLabel, SUFFIX, typeLabel } from './tree.js';

const PROJECTS = 'okbsp.projects';
const tabs = document.querySelector('nav');
const bar = document.querySelector('.bar');
const choose = document.querySelector('#choose');
const browse = document.querySelector('#browse');
const search = document.querySelector('#search');
const projects = () => JSON.parse(localStorage.getItem(PROJECTS) || '[]');
const save = paths => localStorage.setItem(PROJECTS, JSON.stringify(paths));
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
const go = (kind, path, root = '') => {
  location.hash = new URLSearchParams({ kind, path, root }).toString();
};
const home = () => { location.hash = ''; };

function showTabs(paths, active, picking = false) {
  tabs.hidden = picking && !paths.length;
  tabs.replaceChildren();
  for (const path of paths) {
    const selected = path === active;
    const label = paths.some(p => p !== path && baseName(p) === baseName(path)) ? path : baseName(path);
    const tab = el('button', { textContent: label, title: path, ariaPressed: String(selected),
      onclick: () => go('project', path, path) });
    tabs.append(tab);
    if (selected) {
      tabs.append(el('button', { className: 'close', textContent: '×', ariaLabel: 'Убрать проект из списка',
        onclick: () => {
          if (!confirm('Убрать «' + path + '» из списка проектов? Файлы на Диске сохранятся.')) return;
          save(projects().filter(p => p !== path));
          home();
        } }));
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  if (!picking) tabs.append(el('button', { className: 'plus', ariaLabel: 'Добавить проект',
    textContent: paths.length ? '+' : '+  Добавить проект', onclick: () => go('pick', '/') }));
}

function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { className: 'toast', role: 'alert', textContent: text });
  document.body.append(t);
  setTimeout(() => t.remove(), 6000);
}

function showLogin(message = '') {
  turn++;
  tabs.hidden = bar.hidden = exit.hidden = search.hidden = true;
  tabs.replaceChildren();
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
  search.hidden = true;
  search.value = '';
  const params = new URLSearchParams(location.hash.slice(1));
  const paths = projects();
  const kind = params.get('kind');
  const picking = kind === 'pick';
  const tree = kind === 'tree';
  const start = kind === 'project';
  const root = params.get('root');
  const path = params.get('path') || '/';
  const valid = path.startsWith('/') && !path.split('/').some(p => p === '.' || p === '..');
  const inside = paths.includes(root) && (path === root || path.startsWith(root + '/'));
  exit.hidden = false;
  if (!valid || (!picking && !inside)) {
    if (paths.length) {
      history.replaceState(null, '', '#' + new URLSearchParams({ kind: 'project', path: paths[0], root: paths[0] }));
      return route();
    }
    showTabs([], null);
    bar.hidden = true;
    main.replaceChildren(el('p', { className: 'center', textContent: 'Выберите папку проекта на Яндекс Диске.' }));
    return;
  }
  showTabs(paths, picking ? null : root, picking);
  bar.hidden = false;
  // Из структуры, лежащей в папке проекта, «Назад» ведёт к её началу, а не к списку папок.
  const up = parentDir(path);
  back.hidden = !picking && path === root;
  back.ariaLabel = picking && path === '/' ? 'Отменить выбор' : 'На уровень выше';
  back.onclick = picking && path === '/' ? home : () => go(picking ? 'pick' : tree && up === root ? 'project' : 'folder', up, picking ? '' : root);
  choose.hidden = true;
  browse.hidden = picking;
  browse.textContent = start || tree ? 'Папки' : 'Структура';
  browse.onclick = () => go(start || tree ? 'folder' : 'project', root, root);
  const caption = picking ? 'Выбор папки' : path === root ? 'Содержимое проекта' : baseName(path);
  head(tree ? baseName(path).replace(SUFFIX, '') : caption, picking ? (path === '/' ? 'Яндекс Диск' : path) : '');
  main.replaceChildren(el('p', { className: 'center', textContent: 'Загрузка…' }));
  try {
    const view = tree ? await project(path) : start ? await projectStart(path) : await folder(path, picking, root);
    if (mine !== turn) return;
    if (picking && path !== '/') {
      choose.hidden = false;
      choose.textContent = paths.includes(path) ? 'Открыть проект' : 'Выбрать папку';
      choose.onclick = () => {
        save([...new Set([...projects(), path])]);
        go('project', path, path);
      };
    }
    if (view.head) head(...view.head);
    main.replaceChildren(view.node);
    search.hidden = !view.find;
    search.oninput = () => view.find(search.value);
    scrollTo(0, 0);
  } catch (e) {
    if (mine !== turn) return;
    if (e instanceof disk.AuthError) return showLogin(e.message);
    main.replaceChildren(el('div', { className: 'center' },
      el('p', { className: 'error', textContent: e.message }),
      el('button', { className: 'primary', textContent: 'Повторить', onclick: route })));
  }
}

/** Начало проекта: одна структура открывается сразу, из нескольких предлагается выбрать. */
async function projectStart(root) {
  const found = (await disk.list(root)).filter(i => i.type === 'file' && isTreeFile(i.name));
  if (found.length === 1) return project(root + '/' + found[0].name);
  if (!found.length) return { head: [baseName(root)], node: el('p', { className: 'center',
    textContent: 'В папке проекта нет файла структуры. Его создаёт менеджер на компьютере, когда читает сборку. PDF можно открыть через «Папки».' }) };
  return { head: ['Выберите структуру'], node: el('div', {}, ...found.map(f =>
    el('button', { className: 'line', onclick: () => go('tree', root + '/' + f.name, root) },
      el('span', { className: 'icon asm', ariaHidden: 'true' }),
      el('span', { className: 'text', textContent: f.name.normalize('NFC').replace(SUFFIX, '') })))) };
}

async function folder(path, picking, root) {
  const items = await disk.list(path);
  const join = name => (path === '/' ? '' : path) + '/' + name;
  const node = el('div');
  const line = (icon, text, note, onclick) => node.append(el('button', { className: 'line', onclick },
    el('span', { className: 'icon ' + icon, ariaHidden: 'true' }),
    el('span', { className: 'text' }, text, ...(note ? [el('small', { textContent: note })] : []))));
  const structures = items.filter(i => i.type === 'file' && isTreeFile(i.name));
  if (!picking) for (const f of structures)
    line('asm', f.name.normalize('NFC').replace(SUFFIX, ''), 'Структура проекта', () => go('tree', join(f.name), root));
  for (const d of items.filter(i => i.type === 'dir'))
    line('dir', d.name, '', () => go(picking ? 'pick' : 'folder', join(d.name), root));
  if (!picking) for (const f of items.filter(i => i.type === 'file' && /\.pdf$/i.test(i.name)))
    line('file', f.name, '', () => openPdf(join(f.name)));
  if (picking && structures.length) node.prepend(el('p', { className: 'hint', textContent: 'В папке есть структура проекта' }));
  if (!node.children.length) node.append(el('p', { className: 'center', textContent: picking ? 'Нет вложенных папок.' : 'Здесь нет подпапок, структур и PDF.' }));
  return { node };
}

function badge(r, top) {
  const style = { 'Сборка': top ? 'root' : 'asm', 'Крепёж': 'fast', 'ПКИ': 'buy', 'Деталь': 'part' }[r.type] ?? 'root';
  return el('span', { className: 'cell' }, el('span', { className: 'tag ' + style, textContent: typeLabel(r, top), title: r.type }));
}

function columnHeaders() {
  const key = 'okbsp.vertical.v2'; // Набор столбцов изменился, прежняя запись не подходит.
  const columns = el('div', { className: 'columns' });
  const labels = ['Наименование\nОбозначение', 'Тип', 'PDF', '3D', 'Кол.'];
  const menu = el('div', { className: 'orientation', popover: 'auto' });
  const cells = labels.map(label => el('button', { textContent: label, title: 'Направление заголовка' }));
  const apply = flags => cells.forEach((cell, i) => cell.classList.toggle('vertical', !!flags[i]));
  apply(JSON.parse(localStorage.getItem(key) || '[]'));
  cells.forEach((cell, index) => {
    let timer;
    const cancel = () => clearTimeout(timer);
    const open = () => {
      cancel();
      if (menu.matches(':popover-open')) return;
      const current = cells.map(c => c.classList.contains('vertical'));
      const action = (text, flags) => el('button', { textContent: text, onclick: () => {
        apply(flags);
        localStorage.setItem(key, JSON.stringify(flags));
        menu.hidePopover();
        cell.focus({ preventScroll: true });
      } });
      menu.replaceChildren(
        action(current[index] ? 'Заголовок горизонтально' : 'Заголовок вертикально',
          current.map((flag, i) => i === index ? !flag : flag)),
        action('Все вертикально', cells.map(() => true)),
        action('Все горизонтально', cells.map(() => false)));
      menu.showPopover();
      const rect = cell.getBoundingClientRect();
      menu.style.left = Math.max(4, Math.min(rect.left, innerWidth - menu.offsetWidth - 4)) + 'px';
      menu.style.top = Math.max(4, Math.min(rect.bottom, innerHeight - menu.offsetHeight - 4)) + 'px';
      menu.firstChild.focus({ preventScroll: true });
    };
    cell.oncontextmenu = e => { e.preventDefault(); open(); };
    cell.onpointerdown = e => { if (e.pointerType === 'touch') timer = setTimeout(open, 500); };
    cell.onpointercancel = cell.onpointerup = cell.onpointerleave = cancel;
    cell.onclick = e => { if (e.detail === 0) open(); };
  });
  columns.append(...cells, menu);
  return columns;
}

async function project(path) {
  const tree = parse(await disk.readText(path));
  const kids = childrenOf(tree.rows);
  const toDisk = diskPaths(tree, parentDir(path));
  const body = el('div');
  const results = el('div', { hidden: true });
  const node = el('div', { className: 'structure' }, columnHeaders(), body, results);
  const all = [];

  const subtitle = r => r.name && r.mark !== r.name ? r.mark : '';
  /** Строка таблицы. Нажатие открывает PDF, у сборки без PDF раскрывает состав. */
  function line(r, { top = false, lead, toggle, note = subtitle(r) }) {
    const label = r.name || r.mark;
    const pdf = mainPdf(r);
    const act = () => {
      if (pdf) openPdf(toDisk(pdf));
      else if (toggle) toggle();
      else toast(r.cdw ? 'PDF нет, есть только чертёж КОМПАС (CDW).' : 'У позиции нет чертежа.');
    };
    const text = el('span', { className: 'text' }, label, ...(note ? [el('small', { textContent: note })] : []));
    const cell = (value, style, title) => el('span', { className: 'cell ' + style, textContent: value, title });
    const doc = r.pdf.length > 1
      ? el('button', { className: 'cell pdf', textContent: 'PDF\n' + r.pdf.length + ' шт', ariaLabel: 'Выбрать PDF: ' + label,
        onclick: e => { e.stopPropagation(); choosePdf(r, toDisk); } })
      : pdf ? cell('PDF', 'pdf', 'Есть PDF') : r.cdw ? cell('CDW', 'cdw', 'Есть чертёж КОМПАС, PDF нет') : cell('—', 'no', 'Чертежа нет');
    const model = modelLabel(r);
    return el('div', { className: 'row' + (pdf || toggle ? ' active' : ''), onclick: act }, lead,
      el('button', { className: 'name' + (toggle ? ' group' : ''), title: pdf ? 'Открыть PDF' : '' }, text),
      badge(r, top), doc,
      cell(model, model === '3D' ? 'model' : 'no', model === '3D' ? 'Есть 3D-модель' : 'Нет файла 3D-модели'),
      cell(fmtQty(r.qty), 'qty', 'Количество в сборке'));
  }

  function add(into, r, depth) {
    const children = kids(r.id);
    const branch = el('div', { hidden: true, className: depth < 6 ? 'branch' : '' });
    let filled = false;
    const open = show => {
      if (!filled) { filled = true; for (const c of children) add(branch, c, depth + 1); }
      branch.hidden = !show;
      lead.ariaExpanded = String(show);
      lead.ariaLabel = (show ? 'Свернуть: ' : 'Раскрыть: ') + (r.name || r.mark);
    };
    const toggle = children.length ? () => open(branch.hidden) : null;
    const lead = toggle
      ? el('button', { className: 'arrow', onclick: e => { e.stopPropagation(); toggle(); } })
      : el('span', { className: 'arrow none' });
    into.append(el('div', { className: 'item' }, line(r, { top: !depth, lead, toggle }), branch));
    if (toggle) open(depth === 0);
  }
  (function walk(id, parent) { for (const r of kids(id)) { all.push({ r, parent }); walk(r.id, r); } })(null, null);
  for (const r of kids(null)) add(body, r, 0);
  if (!all.length) node.replaceChildren(el('p', { className: 'center', textContent: 'В структуре нет позиций.' }));

  function find(query) {
    const match = matcher(query);
    body.hidden = !!match;
    results.hidden = !match;
    if (!match) return results.replaceChildren();
    const found = all.filter(x => match(x.r));
    const LIMIT = 200;
    results.replaceChildren(
      el('p', { className: 'hint', role: 'status', textContent: found.length > LIMIT ? `Найдено: ${found.length}, показаны первые ${LIMIT}` : 'Найдено: ' + found.length }),
      ...found.slice(0, LIMIT).map(({ r, parent }) => line(r, { top: !parent, lead: el('span', { className: 'arrow none' }),
        note: [subtitle(r), parent ? 'в: ' + (parent.name || parent.mark) : ''].filter(Boolean).join(' · ') })));
    scrollTo(0, 0);
  }
  const root = kids(null)[0];
  return { node, find: all.length ? find : null, head: [root?.name || baseName(path).replace(SUFFIX, ''), tree.stamp ? 'Структура от ' + tree.stamp : ''] };
}

function choosePdf(r, toDisk) {
  const dialog = el('dialog', { onclose: () => dialog.remove() }, el('h2', { textContent: r.name || r.mark }));
  for (const p of r.pdf) dialog.append(el('button', {
    className: 'line', textContent: (pdfLabel(r, p) && pdfLabel(r, p) + ' · ') + p.split(/[\\/]/).pop(),
    onclick: () => { dialog.close(); openPdf(toDisk(p)); },
  }));
  dialog.append(el('button', { className: 'line', textContent: 'Закрыть', onclick: () => dialog.close() }));
  document.body.append(dialog);
  dialog.showModal();
}

let closeView = null;

function openPdf(path) {
  if (!path) return toast('Этот PDF лежит вне Яндекс Диска, с телефона он недоступен.');
  // Отдельная запись истории: кнопка и жест «Назад» закрывают просмотр, а дерево остаётся на месте.
  history.pushState({ pdf: path }, '');
  showPdf(path);
}

function showPdf(path) {
  closeView?.();
  closeView = openViewer({
    name: baseName(path).replace(/\.pdf$/i, ''),
    read: () => disk.readBytes(path),
    close: () => history.back(),
    failed: e => {
      if (e instanceof disk.AuthError) {
        queueMicrotask(() => { hidePdf(); showLogin(e.message); });
        return '';
      }
      return el('div', { className: 'center' },
        el('p', { className: 'error', textContent: e.message }),
        el('button', { className: 'primary', textContent: 'Открыть в новой вкладке', onclick: () => openTab(path) }));
    },
  });
}

function hidePdf() {
  closeView?.();
  closeView = null;
}

/** Запасной путь: PDF показывает или скачивает сам браузер. */
async function openTab(path) {
  // Вкладка открывается сразу по нажатию, иначе браузер посчитает её всплывающим окном.
  const tab = window.open('', '_blank');
  if (!tab) return toast('Браузер не дал открыть вкладку. Разрешите всплывающие окна для этой страницы.');
  tab.opener = null;
  tab.document.body.textContent = 'Открываю PDF…';
  try {
    tab.location.replace(await disk.link(path));
  } catch (e) {
    tab.close();
    if (e instanceof disk.AuthError) { hidePdf(); showLogin(e.message); }
    else toast(e.message);
  }
}

exit.onclick = () => { disk.logout(); localStorage.removeItem(PROJECTS); localStorage.removeItem('okbsp.last'); history.replaceState(null, '', location.pathname); showLogin(); };
const problem = disk.finishLogin();
addEventListener('hashchange', route);
addEventListener('popstate', e => {
  hidePdf();
  if (e.state?.pdf && disk.loggedIn()) showPdf(e.state.pdf);
});
if (problem) showLogin(problem);
else {
  route();
  if (history.state?.pdf && disk.loggedIn()) showPdf(history.state.pdf);
}
