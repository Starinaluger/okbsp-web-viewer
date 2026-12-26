import assert from 'node:assert/strict';
import test from 'node:test';
import { childrenOf, diskPaths, isTreeFile, parse } from '../js/tree.js';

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
test('имя файла структуры', () => {
  assert.ok(isTreeFile('Блок · структура ОКБСП.json'));
  assert.ok(!isTreeFile('Блок.json'));
});
