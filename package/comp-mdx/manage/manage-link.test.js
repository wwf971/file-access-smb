import assert from 'node:assert/strict';
import test from 'node:test';
import { folderLinkApiBuild } from './manage-link.js';

function apiMake() {
	const askedList = [];
	const link = (linkId, extra = {}) => ({ linkId, token: `t${linkId}`, target: { driveId: 'd1', path: 'a' }, permissionList: ['read'], ...extra });
	return {
		askedList,
		linkList: async (params) => { askedList.push(['linkList', params]); return { code: 0, message: '', data: { linkList: [link('l1')], describe: { permissionList: [] } } }; },
		linkCreate: async (...args) => { askedList.push(['linkCreate', ...args]); return { code: 0, message: '', data: { link: link('l2', { permissionList: args[2].permissionList }) } }; },
		linkSet: async (...args) => { askedList.push(['linkSet', ...args]); return { code: 0, message: '', data: { link: link(args[1]) } }; },
		linkRevoke: async (...args) => { askedList.push(['linkRevoke', ...args]); return { code: 0, message: '', data: { link: link(args[1], { state: 'revoked' }) } }; },
		linkRemove: async (...args) => { askedList.push(['linkRemove', ...args]); return args[1] === 'gone' ? { code: -3, message: 'no such link', data: null } : { code: 0, message: '', data: {} }; },
	};
}

test('the links of one folder: listed with their keys, and every change told', async () => {
	const api = apiMake();
	let changeCount = 0;
	const linkApi = folderLinkApiBuild({ api, driveId: 'd1', path: 'a', keyAdd: async (one) => ({ ...one, key: `s.${one.token}` }), onChange: () => { changeCount += 1; } });

	const listed = await linkApi.list();
	assert.deepEqual(api.askedList[0], ['linkList', { driveId: 'd1', path: 'a' }]);
	assert.equal(listed.data.linkList[0].key, 's.tl1');
	assert.equal(changeCount, 0);

	// read is given always; deep where it is asked
	const made = await linkApi.create({ expire: 'none', note: 'n', permissionList: ['deep'] });
	assert.deepEqual(api.askedList[1], ['linkCreate', 'd1', 'a', { expire: 'none', note: 'n', permissionList: ['read', 'deep'] }]);
	assert.equal(made.data.key, 's.tl2');
	assert.equal(changeCount, 1);

	// what is not given is not sent as a change of the permissions
	await linkApi.set({ linkId: 'l1', note: 'x' });
	assert.deepEqual(api.askedList[2], ['linkSet', 'd1', 'l1', { expire: undefined, note: 'x', permissionList: undefined }]);
	await linkApi.set({ linkId: 'l1', permissionList: [] });
	assert.deepEqual(api.askedList[3][3].permissionList, ['read']);

	const revoked = await linkApi.revoke({ linkId: 'l1' });
	assert.equal(revoked.data.state, 'revoked');
	const removed = await linkApi.remove({ linkId: 'l1' });
	assert.deepEqual(removed.data, { linkId: 'l1' });
	assert.equal(changeCount, 5);

	// a refusal is handed on as it is, and nothing is told
	const refused = await linkApi.remove({ linkId: 'gone' });
	assert.equal(refused.code, -3);
	assert.equal(changeCount, 5);
});
