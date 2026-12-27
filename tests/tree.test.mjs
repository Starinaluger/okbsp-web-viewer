import assert from 'node:assert/strict';
import test from 'node:test';
import { childrenOf, diskPaths, isTreeFile, mainPdf, matcher, modelLabel, parse, pdfLabel, typeLabel } from '../js/tree.js';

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
test('тип и 3D-модель', () => {
  const [a, b, c] = parse(JSON.stringify({ rows: [{ type: 'Сборка', file: 'a.a3d', docs: ['a.CDW'] }, { type: 'Деталь', file: '' }, { type: 'Крепёж' }] })).rows;
  assert.deepEqual([typeLabel(a, true), typeLabel(a, false), typeLabel(b), typeLabel(c)], ['СБ', 'Под.', 'Дет.', 'Креп.']);
  assert.deepEqual([a, b, c].map(modelLabel), ['3D', 'вирт.', '—']);
  assert.deepEqual([a.cdw, b.cdw], [true, false]);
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
