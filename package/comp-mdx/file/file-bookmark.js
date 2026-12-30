// The bookmarks of an account as a tree: places (a drive and a path) gathered in folders that nest. The
// service keeps them whole (bookmarkGet / bookmarkSet with a version); every change here is a function
// from the list to the list, so a change that met another device's is made again on what that one wrote.
// The order among the things of one folder is the person's: ranks, given the first time something is
// dragged (the kit's rank.js). Pure: tested by file-bookmark.test.js.
//
//   Bookmark { id, kind (folder | place), name, parentId ('' at the top), rank?, driveId?, path? }

import { rankMove, rankSort } from '@wwf971/react-comp-misc/mui/rank.js';
import { pathNormalize } from './file-format.js';

export const BOOKMARK_FOLDER = 'folder';
export const BOOKMARK_PLACE = 'place';

const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
export function idMake(length = 12, random = Math.random) {
	let text = '';
	for (let index = 0; index < length; index += 1) text += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
	return text;
}

// what the service answered, read: anything that is no bookmark is dropped, a thing whose folder is
// gone stands at the top
export function bookmarkListRead(itemList) {
	const list = (Array.isArray(itemList) ? itemList : []).filter((one) => one && typeof one.id === 'string' && one.id && (one.kind === BOOKMARK_FOLDER || one.kind === BOOKMARK_PLACE))
		.map((one) => ({
			id: one.id, kind: one.kind, name: String(one.name ?? ''), parentId: String(one.parentId ?? ''),
			...(one.rank ? { rank: String(one.rank) } : {}),
			...(one.kind === BOOKMARK_PLACE ? { driveId: String(one.driveId ?? ''), path: pathNormalize(one.path) } : {}),
		}));
	const folderSet = new Set(list.filter((one) => one.kind === BOOKMARK_FOLDER).map((one) => one.id));
	return list.map((one) => (one.parentId && !folderSet.has(one.parentId) ? { ...one, parentId: '' } : one));
}

// the things of one folder, in the person's order
export const bookmarkChildList = (itemList, parentId = '') => rankSort(itemList.filter((one) => one.parentId === parentId), (one) => one.rank ?? '');

// the whole tree in the order it is drawn: a folder, then what it holds; each with its depth
export function bookmarkRowList(itemList, parentId = '', depth = 0) {
	const rowList = [];
	for (const one of bookmarkChildList(itemList, parentId)) {
		rowList.push({ ...one, depth });
		if (one.kind === BOOKMARK_FOLDER) rowList.push(...bookmarkRowList(itemList, one.id, depth + 1));
	}
	return rowList;
}

// every id below a folder
export function bookmarkBelowIdList(itemList, id) {
	const found = [];
	const walk = (parentId) => {
		for (const one of itemList) {
			if (one.parentId !== parentId) continue;
			found.push(one.id);
			if (one.kind === BOOKMARK_FOLDER) walk(one.id);
		}
	};
	walk(id);
	return found;
}

export const bookmarkOfPlace = (itemList, driveId, path) => itemList.find((one) => one.kind === BOOKMARK_PLACE && one.driveId === driveId && one.path === pathNormalize(path)) ?? null;

// ---------------------------------------------------------------------------------- the changes
// each: (itemList) -> itemList

export const bookmarkAdd = (item) => (itemList) => (itemList.some((one) => one.id === item.id) ? itemList : [...itemList, item]);

export const bookmarkPlaceMake = ({ id = idMake(), name, driveId, path, parentId = '' }) => ({ id, kind: BOOKMARK_PLACE, name: String(name ?? ''), parentId, driveId, path: pathNormalize(path) });
export const bookmarkFolderMake = ({ id = idMake(), name, parentId = '' }) => ({ id, kind: BOOKMARK_FOLDER, name: String(name ?? ''), parentId });

export const bookmarkRename = (id, name) => (itemList) => itemList.map((one) => (one.id === id ? { ...one, name: String(name) } : one));

// a folder goes with everything in it
export const bookmarkRemove = (id) => (itemList) => {
	const goneSet = new Set([id, ...bookmarkBelowIdList(itemList, id)]);
	return itemList.filter((one) => !goneSet.has(one.id));
};

// into a folder (parentId '' the top), right before beforeId or right after afterId among what it holds;
// neither: the last there. a folder is never put into itself or below itself
export const bookmarkMove = (id, { parentId = '', beforeId, afterId } = {}) => (itemList) => {
	const moved = itemList.find((one) => one.id === id);
	if (!moved) return itemList;
	if (parentId && (parentId === id || bookmarkBelowIdList(itemList, id).includes(parentId))) return itemList;
	if (parentId && !itemList.some((one) => one.id === parentId && one.kind === BOOKMARK_FOLDER)) return itemList;
	const siblingList = bookmarkChildList(itemList, parentId).filter((one) => one.id !== id);
	let index = siblingList.length;
	if (beforeId) {
		const at = siblingList.findIndex((one) => one.id === beforeId);
		if (at >= 0) index = at;
	} else if (afterId) {
		const at = siblingList.findIndex((one) => one.id === afterId);
		if (at >= 0) index = at + 1;
	}
	const rankById = new Map(itemList.map((one) => [one.id, one.rank ?? '']));
	const answer = rankMove({ idList: siblingList.map((one) => one.id), rankOf: (one) => (one === id ? '' : rankById.get(one) ?? ''), movedIdList: [id], index });
	const written = answer.code === 0 ? answer.data.rankById : {};
	return itemList.map((one) => {
		const rank = written[one.id];
		if (one.id === id) return { ...one, parentId, ...(rank ? { rank } : {}) };
		return rank ? { ...one, rank } : one;
	});
};

// the folders a thing may be moved into: every folder but itself and those below it, with its depth
export function bookmarkFolderChoiceList(itemList, id) {
	const forbiddenSet = new Set([id, ...bookmarkBelowIdList(itemList, id)]);
	return bookmarkRowList(itemList).filter((one) => one.kind === BOOKMARK_FOLDER && !forbiddenSet.has(one.id));
}
