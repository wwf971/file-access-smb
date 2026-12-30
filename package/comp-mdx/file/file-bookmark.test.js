import test from 'node:test';
import assert from 'node:assert/strict';
import {
	bookmarkAdd, bookmarkBelowIdList, bookmarkFolderChoiceList, bookmarkFolderMake, bookmarkListRead, bookmarkMove, bookmarkOfPlace, bookmarkPlaceMake, bookmarkRemove, bookmarkRename, bookmarkRowList,
} from './file-bookmark.js';

const start = () => [
	bookmarkFolderMake({ id: 'f1', name: 'Work' }),
	bookmarkPlaceMake({ id: 'p1', name: 'Photos', driveId: 'd1', path: 'photo' }),
	bookmarkPlaceMake({ id: 'p2', name: 'Docs', driveId: 'd1', path: 'doc', parentId: 'f1' }),
	bookmarkFolderMake({ id: 'f2', name: 'Deep', parentId: 'f1' }),
];

test('the tree is drawn folder by folder; nothing is ranked until something is moved', () => {
	const rowList = bookmarkRowList(start());
	assert.deepEqual(rowList.map((one) => [one.id, one.depth]), [['f1', 0], ['p2', 1], ['f2', 1], ['p1', 0]]);
	assert.ok(start().every((one) => !one.rank));
});

test('a thing moved gets a rank between its neighbours, and stands where it was put', () => {
	let list = start();
	list = bookmarkMove('p1', { parentId: '', beforeId: 'f1' })(list);
	assert.deepEqual(bookmarkRowList(list).filter((one) => one.depth === 0).map((one) => one.id), ['p1', 'f1']);
	list = bookmarkMove('p1', { parentId: 'f1', afterId: 'p2' })(list);
	assert.deepEqual(bookmarkRowList(list).map((one) => one.id), ['f1', 'p2', 'p1', 'f2']);
	list = bookmarkMove('f2', { parentId: '' })(list);
	assert.deepEqual(bookmarkRowList(list).map((one) => one.id), ['f1', 'p2', 'p1', 'f2']);
	assert.equal(list.find((one) => one.id === 'f2').parentId, '');
});

test('a folder never goes into itself; removing a folder removes what it holds', () => {
	const list = start();
	assert.equal(bookmarkMove('f1', { parentId: 'f2' })(list), list);
	assert.deepEqual(bookmarkBelowIdList(list, 'f1'), ['p2', 'f2']);
	assert.deepEqual(bookmarkRemove('f1')(list).map((one) => one.id), ['p1']);
	assert.deepEqual(bookmarkFolderChoiceList(list, 'f1').map((one) => one.id), []);
	assert.deepEqual(bookmarkFolderChoiceList(list, 'p1').map((one) => one.id), ['f1', 'f2']);
});

test('added once, renamed, found by its place; what is no bookmark is dropped when read', () => {
	let list = start();
	list = bookmarkAdd(bookmarkPlaceMake({ id: 'p1', name: 'again', driveId: 'd1', path: 'x' }))(list);
	assert.equal(list.length, 4);
	list = bookmarkRename('p1', 'Pictures')(list);
	assert.equal(bookmarkOfPlace(list, 'd1', '/photo/').name, 'Pictures');
	const read = bookmarkListRead([{ id: 'a', kind: 'place', name: 'x', parentId: 'gone', driveId: 'd', path: 'p/' }, { id: '', kind: 'folder' }, { kind: 'x' }]);
	assert.deepEqual(read, [{ id: 'a', kind: 'place', name: 'x', parentId: '', driveId: 'd', path: 'p' }]);
});
