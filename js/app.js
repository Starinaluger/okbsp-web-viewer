import * as disk from './disk.js';
import { openViewer } from './pdf.js';
import { branchOrder, chipMatch, CHIPS, childrenOf, compareBy, designation, diskPaths, fmtQty, isTreeFile, isVirtual, mainPdf, matcher, parse, pdfLabel, SUFFIX, typeLabel, withSpecs } from './tree.js';

const PROJECTS = 'okbsp.projects';
const tabs = document.querySelector('nav');
const bar = document.querySelector('.bar');
const choose = document.querySelector('#choose');
const browse = document.querySelector('#browse');
const finder = document.querySelector('.finder');
const search = document.querySelector('#search');
const number = document.querySelector('#number');
const chips = document.querySelector('.chips');
const mode = document.querySelector('#mode');
const LIST = 'okbsp.list';
const isList = () => localStorage.getItem(LIST) === '1';
const DECIMAL = 'okbsp.decimal';
const isDecimal = () => localStorage.getItem(DECIMAL) === '1';
function showNumber() {
  document.body.classList.toggle('decimals', isDecimal());
  number.textContent = isDecimal() ? 'Децим.' : 'Внутр.';
}
showNumber();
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
  tabs.hidden = bar.hidden = exit.hidden = finder.hidden = true;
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
  finder.hidden = true;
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
    finder.hidden = !view.find;
    chips.replaceChildren(...(view.chips ?? []));
    search.oninput = () => view.find(search.value);
    mode.onclick = () => { localStorage.setItem(LIST, isList() ? '0' : '1'); view.refresh(); };
    number.onclick = () => { localStorage.setItem(DECIMAL, isDecimal() ? '0' : '1'); showNumber(); view.refresh(); };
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

const cube = (x, y, s) => `M${x} ${y - s}L${x + s * .87} ${y - s / 2}V${y + s / 2}L${x} ${y + s}L${x - s * .87} ${y + s / 2}V${y - s / 2}ZM${x - s * .87} ${y - s / 2}L${x} ${y}L${x + s * .87} ${y - s / 2}M${x} ${y}V${y + s}`;
const ICONS = {
  part: cube(12, 12, 9.5),
  asm: cube(12, 6.8, 5.2) + cube(6.6, 16.6, 5.2) + cube(17.4, 16.6, 5.2),
  sheet: 'M5 2H15L20 7V22H5ZM15 2V7H20M8 12H17M8 16H15',
  fast: 'M7 3H17V7H7ZM10 7V19L12 22L14 19V7M10 12L14 10M10 16L14 14',
  spec: 'M4 3H20V21H4ZM4 8H20M9 8V21M12 12H17M12 16H17',
  buy: 'M7 7H17V17H7ZM9 3V7M12 3V7M15 3V7M9 17V21M12 17V21M15 17V21M3 9H7M3 12H7M3 15H7M17 9H21M17 12H21M17 15H21',
};
function icon(name, style = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'svg ' + style);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
const KIND = { 'Сборка': 'asm', 'Крепёж': 'fast', 'ПКИ': 'buy', 'Спецификация': 'spec' };

function badge(r, top) {
  const style = top ? 'root' : KIND[r.type] ?? 'part';
  return el('span', { className: 'cell type' }, el('span', { className: 'tag ' + style, textContent: typeLabel(r, top), title: r.type }));
}

/** Шапка. Нажатие сортирует, как в менеджере: по убыванию, по возрастанию, без сортировки. Долгое нажатие или правая кнопка — направление надписи. */
function columnHeaders(onSort) {
  const key = 'okbsp.vertical.v3';
  const columns = el('div', { className: 'columns' });
  const heads = [['Наименование', 'name'], ['Обозн.', 'mark'], ['Тип', 'type'], ['Документы', ''], ['Шт', 'qty']];
  const menu = el('div', { className: 'orientation', popover: 'auto' });
  const cells = heads.map(([label, sort]) => el('button', { className: 'h-' + (sort || 'docs') }, el('span', { textContent: label })));
  const apply = flags => cells.forEach((cell, i) => cell.classList.toggle('vertical', !!flags[i]));
  apply(JSON.parse(localStorage.getItem(key) || '[]'));
  let sorted = '', direction = 0;
  cells.forEach((cell, index) => {
    let timer, held = false;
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
    cell.oncontextmenu = e => { e.preventDefault(); held = e.pointerType === 'touch'; open(); };
    // Меню открывается, когда палец отпущен: иначе то же касание его и закроет.
    cell.onpointerdown = e => { held = false; if (e.pointerType === 'touch') timer = setTimeout(() => { held = true; }, 500); };
    cell.onpointercancel = cell.onpointerup = cell.onpointerleave = cancel;
    cell.onclick = () => {
      if (held) { held = false; return open(); }
      const sort = heads[index][1];
      if (!sort) return;
      direction = sorted !== sort ? -1 : direction === -1 ? 1 : 0;
      sorted = direction ? sort : '';
      cells.forEach((c, i) => { c.dataset.sort = sorted && heads[i][1] === sorted ? (direction > 0 ? 'up' : 'down') : ''; });
      onSort(sorted, direction);
    };
  });
  columns.append(...cells, menu);
  return columns;
}

async function project(path) {
  const tree = parse(await disk.readText(path));
  const children = childrenOf(withSpecs(tree.rows));
  // Выбранные чипсы показывают список, убранные прячут свои строки вместе с составом.
  const chosen = new Set(), removed = new Set();
  const kids = id => branchOrder(children(id)).filter(r => id === null || !chipMatch(r, removed));
  const toDisk = diskPaths(tree, parentDir(path));
  const body = el('div');
  const results = el('div', { hidden: true });
  let query = '', sorting = null;
  const node = el('div', { className: 'structure' }, columnHeaders((key, direction) => { sorting = key ? { key, direction } : null; list(); }), body, results);
  let all = [];
  const opened = new Map();
  let selected = null;

  /** Строка таблицы. Нажатие открывает PDF, у сборки без PDF раскрывает состав. */
  function line(r, { top = false, lead = '', toggle, where = '' }) {
    const label = r.name || r.mark;
    const pdf = mainPdf(r);
    const act = () => {
      selected?.classList.remove('selected');
      (selected = row).classList.add('selected');
      if (pdf) openPdf(toDisk(pdf));
      else if (toggle) toggle();
      else toast(r.cdw ? 'PDF нет, есть только чертёж КОМПАС (CDW).' : 'У позиции нет чертежа.');
    };
    const spec = r.type === 'Спецификация';
    const text = el('span', { className: 'text' }, label);
    // Оба номера в разметке, лишний скрывает переключатель «Внутр. / Децим.».
    const inner = designation(r, false), decimal = designation(r, true);
    if (inner && inner !== label) text.append(el('small', { className: 'inner', textContent: inner }));
    if (decimal && decimal !== label) text.append(el('small', { className: 'decimal', textContent: decimal }));
    if (r.note) text.append(el('small', { className: 'where', textContent: r.note }));
    if (where) text.append(el('small', { className: 'where', textContent: where }));
    const slot = (style, title, child) => el('span', { className: 'slot ' + style, title }, child);
    const model = spec ? slot('', '', '') : r.file ? slot('has', 'Есть 3D-модель', icon(r.type === 'Сборка' ? 'asm' : 'part', 'model'))
      : isVirtual(r) ? slot('virtual', 'Виртуальная: нет файла модели', 'вирт') : slot('off', 'Нет файла 3D-модели', icon('part'));
    const drawing = spec ? slot('', '', '') : r.cdw ? slot('has', 'Есть чертёж КОМПАС', icon('sheet', 'drawing')) : slot('off', 'Нет чертежа КОМПАС', icon('sheet'));
    const doc = r.pdf.length > 1
      ? el('button', { className: 'slot pdf', ariaLabel: 'Выбрать PDF: ' + label,
        onclick: e => { e.stopPropagation(); choosePdf(r, toDisk); } }, 'PDF', el('small', { textContent: r.pdf.length + ' шт' }))
      : pdf ? slot('pdf', 'Есть PDF', 'PDF') : slot('off', 'Нет PDF', '—');
    const row = el('div', { className: 'row' + (pdf || toggle ? ' active' : '') + (r.type === 'Сборка' ? ' group' : spec ? ' spec' : ''), onclick: act },
      el('div', { className: 'title' }, lead,
        el('span', { className: 'kind ' + (top ? 'root' : KIND[r.type] ?? 'part') }, icon(KIND[r.type] ?? 'part')),
        el('button', { className: 'name', title: pdf ? 'Открыть PDF' : '' }, text)),
      badge(r, top),
      el('span', { className: 'cell docs' }, model, drawing, doc),
      el('span', { className: 'cell qty', textContent: spec ? '' : fmtQty(r.qty), title: spec ? '' : 'Количество в сборке' }));
    return row;
  }

  function add(into, r, depth) {
    const inside = kids(r.id);
    const branch = el('div', { hidden: true });
    let filled = false;
    const open = show => {
      if (!filled) { filled = true; for (const c of inside) add(branch, c, depth + 1); }
      branch.hidden = !show;
      opened.set(r.id, show);
      lead.ariaExpanded = String(show);
      lead.ariaLabel = (show ? 'Свернуть: ' : 'Раскрыть: ') + (r.name || r.mark);
    };
    const toggle = inside.length ? () => open(branch.hidden) : null;
    const lead = toggle
      ? el('button', { className: 'arrow', onclick: e => { e.stopPropagation(); toggle(); } })
      : el('span', { className: 'arrow none' });
    const item = el('div', { className: depth ? 'item' : 'item first' }, line(r, { top: !depth, lead, toggle }), branch);
    item.style.setProperty('--d', Math.min(depth, 6));
    into.append(item);
    if (toggle) open(opened.get(r.id) ?? depth === 0);
  }
  function build() {
    all = [];
    (function walk(id, parent) { for (const r of kids(id)) { all.push({ r, parent }); walk(r.id, r); } })(null, null);
    body.replaceChildren();
    for (const r of kids(null)) add(body, r, 0);
  }
  build();
  const buttons = CHIPS.map(([name, hit]) => [name, all.filter(x => hit(x.r)).length]).filter(([, count]) => count).map(([name, count]) => {
    const button = el('button', { className: 'chip', ariaPressed: 'false', title: 'Нажатие — показать, долгое нажатие или правая кнопка — убрать' }, name, el('small', { textContent: count }));
    let timer, held = false;
    const set = (to, other) => {
      const before = removed.size || removed.has(name);
      if (!to.delete(name)) to.add(name);
      other.delete(name);
      button.ariaPressed = String(chosen.has(name));
      button.classList.toggle('without', removed.has(name));
      if (before || to === removed) build();
      list();
    };
    const hold = () => { clearTimeout(timer); if (!held) { held = true; set(removed, chosen); } };
    button.onpointerdown = e => { held = false; if (e.pointerType === 'touch') timer = setTimeout(hold, 500); };
    button.onpointerup = button.onpointercancel = button.onpointerleave = () => clearTimeout(timer);
    button.oncontextmenu = e => { e.preventDefault(); if (e.pointerType !== 'touch') held = false; hold(); held = e.pointerType === 'touch'; };
    button.onclick = () => { if (held) held = false; else set(chosen, removed); };
    return button;
  });
  if (!all.length) node.replaceChildren(el('p', { className: 'center', textContent: 'В структуре нет позиций.' }));

  /** Поиск, чипсы и сортировка показывают плоский список, дерево под ним остаётся как было. */
  function list() {
    const match = matcher(query);
    // Поиск, чипсы и сортировка бывают только списком: пока они включены, переключать нечего.
    const forced = !!match || !!sorting || !!chosen.size;
    const flat = forced || isList();
    mode.disabled = forced;
    mode.textContent = flat ? 'Список' : 'Дерево';
    body.hidden = flat;
    results.hidden = !flat;
    if (!flat) return results.replaceChildren();
    const found = all.filter(x => (!match || match(x.r)) && (!chosen.size || chipMatch(x.r, chosen)));
    if (sorting) {
      const compare = compareBy(sorting.key, sorting.direction, isDecimal());
      found.sort((a, b) => compare(a.r, b.r));
    }
    const LIMIT = 500;
    const count = (match || chosen.size ? 'Найдено: ' : 'Строк: ') + found.length;
    results.replaceChildren(
      el('p', { className: 'hint', role: 'status', textContent: found.length > LIMIT ? `${count}, показаны первые ${LIMIT}` : count }),
      ...found.slice(0, LIMIT).map(({ r, parent }) => line(r, { top: !parent, where: parent ? 'в: ' + (parent.name || parent.mark) : '' })));
    scrollTo(0, 0);
  }
  list();
  const root = kids(null)[0];
  return { node, chips: buttons, find: all.length ? text => { query = text; list(); } : null, refresh: list, head: [root?.name || baseName(path).replace(SUFFIX, ''), tree.stamp ? 'Структура от ' + tree.stamp : ''] };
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
