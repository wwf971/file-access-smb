import test from 'node:test';
import assert from 'node:assert/strict';
import { placeAtBuild, placeAtRead, placeOf, tabBack, tabCanBack, tabCanForward, tabDriveDrop, tabForward, tabGo, tabListRead, tabMake } from './file-tab.js';

test('a place is the address of the portal, and read back', () => {
	assert.equal(placeAtBuild(placeOf('')), '');
	assert.equal(placeAtBuild(placeOf('d1')), 'd1');
	assert.equal(placeAtBuild(placeOf('d1', '/a//b/')), 'd1/a/b');
	assert.deepEqual(placeAtRead('d1/a/b'), { driveId: 'd1', path: 'a/b' });
	assert.deepEqual(placeAtRead(''), { driveId: '', path: '' });
	assert.deepEqual(placeAtRead('/d1'), { driveId: 'd1', path: '' });
});

test('a tab goes back and forward on its own; somewhere new drops what was ahead', () => {
	let tab = tabMake('t1');
	tab = tabGo(tab, placeOf('d1'));
	tab = tabGo(tab, placeOf('d1', 'a'));
	tab = tabGo(tab, placeOf('d1', 'a'));
	assert.equal(tab.backList.length, 2);
	tab = tabBack(tab);
	assert.deepEqual([tab.driveId, tab.path], ['d1', '']);
	assert.ok(tabCanForward(tab));
	tab = tabForward(tab);
	assert.equal(tab.path, 'a');
	tab = tabBack(tabBack(tab));
	assert.equal(tab.driveId, '');
	assert.ok(!tabCanBack(tab));
	tab = tabGo(tab, placeOf('d2'));
	assert.ok(!tabCanForward(tab));
});

test('tabs kept on a device are read again, and a drive that went leaves no place behind', () => {
	const read = tabListRead({ tabList: [{ id: 'a', driveId: 'd1', path: 'x', backList: [{ driveId: 'd2', path: '' }, 5] }, { nope: 1 }], activeId: 'zz' });
	assert.equal(read.tabList.length, 1);
	assert.equal(read.activeId, 'a');
	assert.equal(read.tabList[0].backList.length, 1);
	const dropped = tabDriveDrop(read.tabList[0], (driveId) => driveId === 'd2');
	assert.equal(dropped.driveId, '');
	assert.equal(dropped.backList.length, 1);
});
