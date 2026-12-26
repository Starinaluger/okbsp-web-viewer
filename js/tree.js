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
