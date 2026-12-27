import assert from 'node:assert/strict';
import test from 'node:test';
import { branchOrder, chipMatch, childrenOf, compareBy, designation, diskPaths, isTreeFile, isVirtual, mainPdf, matcher, parse, pdfLabel, typeLabel, withSpecs } from '../js/tree.js';

const home = 'C:\\Users\\Ivan\\YandexDisk\\Work\\PROJECTS\\17_Demo';
const tree = { home, folder: home + '\\01 РКД' };

test('относительный путь считается от папки сборки', () => {
  assert.equal(diskPaths(tree, '/Work/PROJECTS/17_Demo')('PDF/Вал.pdf'), '/Work/PROJECTS/17_Demo/01 РКД/PDF/Вал.pdf');
});
test('абсолютный путь в соседний проект на том же Диске', () => {
  assert.equal(diskPaths(tree, '/Work/PROJECTS/17_Demo')('C:\\Users\\Ivan\\YandexDisk\\Work\\PROJECTS\\21\\А.pdf'), '/Work/PROJECTS/21/А.pdf');
});
test('файл вне Диска недоступен', () => {
  const f = diskPaths(tree, '/Work/PROJECTS/17_Demo');
  assert.equal(f('D:\\Архив\\А.pdf'), null);
  assert.equal(f('\\\\srv\\share\\А.pdf'), null);
  assert.equal(f('C:\\Users\\Ivan\\YandexDisk2\\А.pdf'), null);
  assert.equal(f('..\\..\\..\\..\\..\\А.pdf'), null);
});
test('общая папка подключена в другом месте Диска', () => {
  assert.equal(diskPaths(tree, '/PROJECTS/17_Demo')('А.pdf'), '/PROJECTS/17_Demo/01 РКД/А.pdf');
});
test('JSON в корне проектов, сборка глубже', () => {
  const t = { home: 'C:\\Users\\Ivan\\YandexDisk\\Work', folder: 'C:\\Users\\Ivan\\YandexDisk\\Work\\17\\01' };
  assert.equal(diskPaths(t, '/Work')('А.pdf'), '/Work/17/01/А.pdf');
});
test('дерево: исключённые скрыты, неизвестный родитель попадает наверх', () => {
  const rows = parse(JSON.stringify({ version: 2, rows: [
    { id: 0, parent: null, name: 'Корень' }, { id: 1, parent: 0, name: 'А' },
    { id: 2, parent: 0, name: 'Б', excluded: true }, { id: 3, parent: 99, name: 'В' },
  ] })).rows;
  const kids = childrenOf(rows);
  assert.deepEqual(kids(null).map(r => r.name), ['Корень', 'В']);
  assert.deepEqual(kids('0').map(r => r.name), ['А']);
});
test('ошибки формата', () => {
  assert.throws(() => parse('{'), /повреждён/);
  assert.throws(() => parse('{}'), /нет списка/);
  assert.throws(() => parse('{"version":3,"rows":[]}'), /версии 3/);
});
test('нажатие на строку: свой сборочный чертёж, затем свой документ, затем первый', () => {
  const pdf = ['АБ.18.00СБ Подвес.pdf', 'АБ.18.10 Привод.pdf', 'D:\\x\\АБ.18.10СБ Привод.pdf'];
  assert.equal(mainPdf({ mark: 'АБ.18.10', file: '', pdf }), pdf[2]);
  assert.equal(mainPdf({ mark: 'АБ.18.10', file: '', pdf: pdf.slice(0, 2) }), pdf[1]);
  assert.equal(mainPdf({ mark: 'АБ.1', file: '', pdf: ['АБ.12 Вал.pdf', 'АБ.1 Ось.pdf'] }), 'АБ.1 Ось.pdf');
  assert.equal(mainPdf({ mark: 'АБ.1', file: '', pdf: ['АБ.1УЧ Ось.pdf', 'АБ.1-Ось.pdf'] }), 'АБ.1-Ось.pdf');
  assert.equal(mainPdf({ mark: '', file: '', pdf }), pdf[0]);
  assert.equal(mainPdf({ mark: 'АБ.1', file: '', pdf: [] }), null);
  // Обозначение уже новое, файлы ещё с внутренним индексом.
  const old = ['АБ.09.00.00 Блок.pdf', 'АБ.09.00.00СБ Блок.pdf'];
  assert.equal(mainPdf({ mark: 'АБ.468242.001', file: 'АБ.09.00.00 Блок.a3d', pdf: old }), old[1]);
  assert.equal(mainPdf({ mark: 'АБ.468242.001', file: 'АБ.09.00.00-Блок.a3d', pdf: old }), old[1]);
  assert.equal(mainPdf({ mark: 'АБ.468242.001', file: 'АБ.09.00.00.a3d', pdf: old }), old[1]);
});
test('подписи СБ и СП, PDF с именем модели', () => {
  const a = { type: 'Сборка', mark: 'АБ.1', file: 'АБ.1 Блок.a3d', pdf: ['АБ.1СБ Блок.pdf', 'АБ.1 Блок.pdf', 'АБ.1Э4 Блок.pdf'] };
  assert.deepEqual(a.pdf.map(p => pdfLabel(a, p)), ['СБ', 'СП', '']);
  assert.equal(mainPdf({ mark: 'АБ.2', file: 'АБ.2 Ось.m3d', pdf: ['АБ.2 Ось_старая.pdf', 'АБ.2 Ось.pdf'] }), 'АБ.2 Ось.pdf');
});
test('строки спецификаций стоят первыми в своей сборке', () => {
  const pdf = ['АБ.1-Блок.pdf', 'АБ.1СБ Блок.pdf', 'АБ.1ГЧ Блок.pdf', 'АБ.1-01Э5 Блок.pdf', 'АБ.12 Вал.pdf'];
  const rows = withSpecs(parse(JSON.stringify({ rows: [
    { id: 0, parent: null, type: 'Сборка', name: 'Блок', mark: 'АБ.1', file: 'АБ.1 Блок.a3d', pdf },
    { id: 1, parent: 0, type: 'Деталь', name: 'Ось', mark: 'АБ.2', file: 'АБ.2 Ось.m3d', pdf: ['АБ.2 Ось.pdf'] },
    { id: 2, parent: 0, type: 'Сборка', name: 'Узел', mark: 'АБ.3', file: 'АБ.3 Узел.a3d', docs: ['АБ.3 Узел.cdw'], pdf: ['АБ.3 Узел.pdf'] },
    { id: 3, parent: 0, type: 'Сборка', name: 'Скрытый', mark: 'АБ.4', excluded: true, pdf: ['АБ.4 Скрытый.pdf'] },
  ] })).rows);
  const kids = childrenOf(rows);
  assert.deepEqual(branchOrder(kids('0')).map(r => [r.type, r.name]), [['Спецификация', 'Спецификация'], ['Деталь', 'Ось'], ['Сборка', 'Узел']]);
  assert.deepEqual(branchOrder(kids('0'))[0].pdf, [pdf[0]]);
  assert.deepEqual(kids('2'), []);
  assert.ok(matcher('спецификация блок')(kids('0').find(r => r.type === 'Спецификация')));
});
test('чипсы: подходит любой из выбранных, виртуальные отдельно от деталей', () => {
  const part = { type: 'Деталь', file: 'а.m3d' }, virtual = { type: 'Деталь', file: '' };
  assert.ok(chipMatch(part, new Set(['Детали', 'ПКИ'])));
  assert.ok(!chipMatch(virtual, new Set(['Детали'])));
  assert.ok(chipMatch(virtual, new Set(['Виртуальные'])));
  assert.ok(!chipMatch(part, new Set()));
});
test('тип и 3D-модель', () => {
  const [a, b, c] = parse(JSON.stringify({ rows: [{ type: 'Сборка', file: 'a.a3d', docs: ['a.CDW'] }, { type: 'Деталь', file: '' }, { type: 'Крепёж' }] })).rows;
  assert.deepEqual([typeLabel(a, true), typeLabel(a, false), typeLabel(b), typeLabel(c)], ['СБ', 'Под', 'Дет', 'Креп']);
  assert.deepEqual([a, b, c].map(isVirtual), [false, true, false]);
  assert.deepEqual([a.cdw, b.cdw], [true, false]);
});
test('порядок групп как в менеджере, внутри группы как в КОМПАСе', () => {
  const rows = [['Сборка', 'с1'], ['Крепёж', 'к1'], ['Деталь', 'д2'], ['ПКИ', 'п1'], ['Деталь', 'д1'], ['Сборка', 'с2']].map(([type, name]) => ({ type, name }));
  assert.deepEqual(branchOrder(rows).map(r => r.name), ['д2', 'д1', 'п1', 'к1', 'с1', 'с2']);
});
test('сортировка по столбцу: числа по значению, пустые в конце', () => {
  const rows = [['Винт М10', ''], ['Винт М3', 'АБ.2'], ['болт', 'АБ.10']].map(([name, mark], i) => ({ name, mark, file: '', type: '', qty: [2, 10, 1][i] }));
  const by = (k, d) => rows.slice().sort(compareBy(k, d, false)).map(r => r.name);
  assert.deepEqual(by('name', 1), ['болт', 'Винт М3', 'Винт М10']);
  assert.deepEqual(by('mark', 1), ['Винт М3', 'болт', 'Винт М10']);
  assert.deepEqual(by('mark', -1), ['болт', 'Винт М3', 'Винт М10']);
  assert.deepEqual(by('qty', -1), ['Винт М3', 'Винт М10', 'болт']);
});
test('внутренний индекс и децимальный номер', () => {
  const r = { mark: 'АБВГ.731113.010', file: 'АБВГ.09.00.01 Корпус.m3d' };
  assert.equal(designation(r, false), 'АБВГ.09.00.01');
  assert.equal(designation(r, true), 'АБВГ.731113.010');
  assert.equal(designation({ mark: 'X', file: 'Гайка М4.m3d' }, false), 'X');
  assert.equal(designation({ mark: '', file: 'АБВГ.21.Т1.00.13-Плита.m3d' }, true), 'АБВГ.21.Т1.00.13');
});
test('поиск по всем словам, без учёта регистра и ё', () => {
  const r = { name: 'Кожух тёплый', mark: 'АБ.17.01', file: 'АБ.99 Кожух.m3d' };
  assert.ok(matcher('аб.99')(r));
  assert.ok(matcher('ТЕПЛ 17.01')(r));
  assert.ok(!matcher('кожух 18')(r));
  assert.equal(matcher('  '), null);
});
test('имя файла структуры', () => {
  assert.ok(isTreeFile('Блок · структура ОКБСП.json'));
  assert.ok(!isTreeFile('Блок.json'));
});
