import test from 'node:test';
import assert from 'node:assert/strict';
import { clashListOf, entryListFilter, entryListSort, nameBothOf, nameIsHidden, selectionRangeOf, viewRead } from './file-list.js';

const list = [
	{ name: 'b.txt', isDir: false, size: 5, mtimeMs: 30 },
	{ name: 'Photos', isDir: true, size: 0, mtimeMs: 10 },
	{ name: 'a10.png', isDir: false, size: 50, mtimeMs: 20 },
	{ name: 'a2.png', isDir: false, size: 7, mtimeMs: 40 },
];

test('folders first, then by the sort; numbers in names read as numbers', () => {
	assert.deepEqual(entryListSort(list).map((one) => one.name), ['Photos', 'a2.png', 'a10.png', 'b.txt']);
	assert.deepEqual(entryListSort(list, { sort: 'size', isReverse: true }).map((one) => one.name), ['Photos', 'a10.png', 'a2.png', 'b.txt']);
	assert.deepEqual(entryListSort(list, { sort: 'time' }).map((one) => one.name), ['Photos', 'a10.png', 'b.txt', 'a2.png']);
});

test('a filter finds every word, any case; hidden names', () => {
	assert.deepEqual(entryListFilter(list, 'PNG a1').map((one) => one.name), ['a10.png']);
	assert.equal(entryListFilter(list, '  ').length, 4);
	assert.ok(nameIsHidden('.git'));
	assert.ok(nameIsHidden('@Recycle'));
	assert.ok(!nameIsHidden('Recycle'));
});

test('a range with Shift, a name kept beside another, clashes', () => {
	assert.deepEqual(selectionRangeOf(['a', 'b', 'c', 'd'], 'c', 'a'), ['a', 'b', 'c']);
	assert.deepEqual(selectionRangeOf(['a', 'b'], 'zz', 'b'), ['b']);
	assert.equal(nameBothOf('a.txt', (name) => ['a.txt', 'a (2).txt'].includes(name)), 'a (3).txt');
	assert.equal(nameBothOf('Makefile', () => false), 'Makefile (2)');
	const clash = clashListOf(list, [{ name: 'B.TXT', size: 9 }, { name: 'new.txt', size: 1 }]);
	assert.equal(clash.length, 1);
	assert.equal(clash[0].bothName, 'B (2).TXT');
	assert.deepEqual(viewRead({ sort: 'nope', look: 'grid' }), { sort: 'name', isReverse: false, look: 'grid' });
});
