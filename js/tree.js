// Разбор файла структуры. Формат задаёт src/py/24-mobile.py настольного менеджера.
export const SUFFIX = ' · структура ОКБСП.json';
const MAX_VERSION = 2;

export const isTreeFile = name => name.normalize('NFC').endsWith(SUFFIX);

export function parse(text) {
  let o;
  try { o = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('Файл структуры повреждён.'); }
  if (!Array.isArray(o?.rows)) throw new Error('В файле структуры нет списка позиций.');
  if ((o.version ?? 1) > MAX_VERSION) throw new Error(`Файл структуры версии ${o.version}: обновите просмотрщик.`);
  const rows = o.rows.map((r, i) => ({
    id: String(r.id ?? i), parent: r.parent == null ? null : String(r.parent),
    name: r.name || '', mark: r.mark || '', type: r.type || '', qty: r.qty ?? 1,
    excluded: !!r.excluded, pdf: (r.pdf || []).filter(Boolean),
    file: fileName(r.file || ''), cdw: (r.docs || []).some(d => /\.cdw$/i.test(d)),
    docs: (r.docs || []).map(fileName),
  }));
  return { stamp: o.stamp || '', folder: o.folder || '', home: o.home || '', rows };
}

/** Функция id → дети. null — верхний уровень. Исключённые позиции не показываются. */
export function childrenOf(rows) {
  const ids = new Set(rows.map(r => r.id));
  const map = new Map();
  for (const r of rows) {
    if (r.excluded) continue;
    const p = r.parent !== null && r.parent !== r.id && ids.has(r.parent) ? r.parent : null;
    if (!map.has(p)) map.set(p, []);
    map.get(p).push(r);
  }
  return id => map.get(id) ?? [];
}

/** Короткая подпись типа, как в настольном менеджере. */
export function typeLabel(r, top) {
  if (/^сбор/i.test(r.type)) return top ? 'СБ' : 'Под';
  return { 'Деталь': 'Дет', 'Крепёж': 'Креп', 'ПКИ': 'ПКИ', 'Спецификация': 'СП' }[r.type] ?? (r.type || '—');
}

/**
 * Признака виртуальной детали в JSON нет: виртуальной считается деталь без файла модели.
 * У крепежа и ПКИ без файла модель обычно библиотечная.
 */
export const isVirtual = r => !r.file && r.type === 'Деталь';

/** Порядок групп внутри сборки, как настроен в менеджере («Порядок в дереве»). Внутри группы — порядок КОМПАСа. */
const GROUPS = ['Спецификация', 'Деталь', 'ПКИ', 'Крепёж', 'Сборка'];
export const branchOrder = rows => rows.slice().sort((a, b) => GROUPS.indexOf(a.type) - GROUPS.indexOf(b.type));

/** Внутренний индекс из имени файла модели: АБВГ.09.00.01. */
export const shortIndex = r => r.file.match(/^[А-ЯЁA-Z]{2,}\.[\dА-ЯЁA-Z.-]*\d(?![\dА-ЯЁа-яёA-Za-z])/)?.[0] ?? '';
/** Обозначение для показа: внутренний индекс или децимальный номер, а без нужного — другое. */
export const designation = (r, decimal) => (decimal ? r.mark || shortIndex(r) : shortIndex(r) || r.mark);

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
/** Сравнение для сортировки по столбцу, как compareTable60 в менеджере: пустые значения всегда в конце. */
export function compareBy(key, direction, decimal) {
  const get = { name: r => r.name || r.mark, mark: r => designation(r, decimal), type: r => r.type, qty: r => r.qty }[key];
  return (a, b) => {
    const x = get(a), y = get(b), blank = v => v == null || v === '' || v === '—';
    if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
    return direction * (key === 'qty' ? x - y : collator.compare(x, y));
  };
}

const fileName = p => p.split(/[\\/]/).pop().normalize('NFC');

const stem = n => n.replace(/\.\w+$/, '');

/** Обозначения, с которых могут начинаться файлы позиции: из штампа и внутренний индекс из имени модели. Они часто разные. */
function marks(r) {
  const index = r.file.match(/^\S*?\d\S*?(?=[\s-]\D|\.\w+$)/)?.[0] ?? '';
  return [r.mark.normalize('NFC'), index].filter(Boolean);
}
/** 3 — свой сборочный чертёж, 2 — свой документ (2.5, если назван как модель), 1 — похожее обозначение (АБ.12 вместо АБ.1, ГЧ, УЧ), 0 — чужой. */
function rank(r, p) {
  const n = fileName(p);
  return Math.max(0, ...marks(r).filter(m => n.startsWith(m)).map(m => {
    const rest = n.slice(m.length);
    return /^\s?СБ(?![А-ЯЁа-яё])/.test(rest) ? 3 : /^[\dА-ЯЁA-Z]/.test(rest) ? 1 : stem(n) === stem(r.file) ? 2.5 : 2;
  }));
}
const isAssemblyDrawing = (r, p) => rank(r, p) === 3;
/**
 * Спецификация сборки: PDF с обозначением сборки без букв и номера исполнения (СБ, ГЧ, -01Э5).
 * Файлов SPW в JSON нет. PDF, названный как чертёж CDW, сделан с чертежа.
 */
function isSpec(r, p) {
  const n = fileName(p), own = rank(r, p);
  return /^сбор/i.test(r.type) && own >= 2 && own < 3
    && !marks(r).some(m => n.startsWith(m) && /^-\d/.test(n.slice(m.length)))
    && !(r.docs ?? []).some(d => stem(d).toLowerCase() === stem(n).toLowerCase());
}
/** Подпись PDF сборки в списке: СБ или СП. */
export const pdfLabel = (r, p) => isAssemblyDrawing(r, p) ? 'СБ' : isSpec(r, p) ? 'СП' : '';

/** Строки спецификаций, как в «Структуре» менеджера: каждая стоит первой в составе своей сборки. */
export function withSpecs(rows) {
  return rows.flatMap(r => [r, ...r.pdf.filter(p => isSpec(r, p)).map((p, i, list) => ({
    id: `сп:${r.id}:${i}`, parent: r.id, name: 'Спецификация', mark: r.mark, type: 'Спецификация', qty: null,
    excluded: r.excluded, pdf: [p], file: r.file, cdw: false, docs: [], note: list.length > 1 ? fileName(p) : '',
  }))]);
}

/** Чипсы-фильтры, как в менеджере. «Исключённых», комментариев и замечаний в файле для телефона нет или они скрыты. */
export const CHIPS = [
  ['Сборки', r => r.type === 'Сборка'], ['Спецификации', r => r.type === 'Спецификация'],
  ['Детали', r => r.type === 'Деталь' && !isVirtual(r)], ['Крепёж', r => r.type === 'Крепёж'],
  ['ПКИ', r => r.type === 'ПКИ'], ['Виртуальные', isVirtual],
];
/** Строка подходит хотя бы под один из выбранных чипсов. */
export const chipMatch = (r, names) => CHIPS.some(([name, hit]) => names.has(name) && hit(r));

/** PDF, который открывается нажатием на строку: свой чертёж важнее чужого, сборочный важнее спецификации. */
export const mainPdf = r => r.pdf.reduce((best, p) => best === null || rank(r, p) > rank(r, best) ? p : best, null);

const plain = s => s.normalize('NFC').toLowerCase().replaceAll('ё', 'е');
/** Поиск: все слова запроса должны быть в наименовании, обозначении или имени файла модели. */
export function matcher(query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return words.length ? r => { const t = plain(r.name + ' ' + r.mark + ' ' + r.file); return words.every(w => t.includes(w)); } : null;
}

const parts = p => p.split(/[\\/]+/).filter(s => s && s !== '.');
const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
const absolute = p => /^([a-z]:|\\\\)/i.test(p);

/**
 * Перевод путей компьютера в пути Диска. JSON лежит в home, поэтому home и jsonDir — одна папка.
 * Общий конец путей отбрасывается, и остаётся корень: C:\Users\…\YandexDisk ↔ '/'.
 * Для файла вне Диска возвращается null.
 */
export function diskPaths(tree, jsonDir) {
  const win = parts(tree.home), cloud = parts(jsonDir);
  while (win.length && cloud.length && same(win.at(-1), cloud.at(-1))) { win.pop(); cloud.pop(); }
  return path => {
    const full = [];
    for (const s of parts(absolute(path) ? path : tree.folder + '\\' + path)) s === '..' ? full.pop() : full.push(s);
    if (!win.length || full.length <= win.length || !win.every((s, i) => same(s, full[i]))) return null;
    return '/' + [...cloud, ...full.slice(win.length)].join('/');
  };
}

export const fmtQty = q => Number(q).toLocaleString('ru-RU', { maximumFractionDigits: 3 });
