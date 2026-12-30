// What a folder holds, as a list a person works with: found by what is typed, chosen as a file manager
// chooses, and what clashes where things are put. Pure: tested by file-list.test.js.

import { extOf } from './file-format.js';

export const SORT_NAME = 'name';
export const SORT_TIME = 'time';
export const SORT_SIZE = 'size';
export const SORT_KIND = 'kind';
export const SORT_LIST = Object.freeze([SORT_NAME, SORT_TIME, SORT_SIZE, SORT_KIND]);
export const LOOK_LIST = 'list';
export const LOOK_GRID = 'grid';
export const VIEW_DEFAULT = Object.freeze({ sort: SORT_NAME, isReverse: false, look: LOOK_LIST });

export function viewRead(kept) {
	return {
		sort: SORT_LIST.includes(kept?.sort) ? kept.sort : VIEW_DEFAULT.sort,
		isReverse: kept?.isReverse === true,
		look: kept?.look === LOOK_GRID ? LOOK_GRID : LOOK_LIST,
	};
}

const nameKey = (name) => String(name ?? '').normalize('NFC').toLowerCase();
const nameCompare = (a, b) => nameKey(a).localeCompare(nameKey(b), undefined, { numeric: true });

// folders first, then by the sort, as the service lists a folder: what a source that sorts nothing
// (a device asking a share itself) and the page (an entry put into a list read already) sort with
export function entryListSort(entryList, { sort = SORT_NAME, isReverse = false } = {}) {
	const valueCompare = (a, b) => {
		if (sort === SORT_TIME) return (a.mtimeMs ?? 0) - (b.mtimeMs ?? 0);
		if (sort === SORT_SIZE) return (a.size ?? 0) - (b.size ?? 0);
		if (sort === SORT_KIND) return extOf(a.name).localeCompare(extOf(b.name));
		return 0;
	};
	const way = isReverse ? -1 : 1;
	return [...entryList].sort((a, b) => {
		if (Boolean(a.isDir) !== Boolean(b.isDir)) return a.isDir ? -1 : 1;
		return (valueCompare(a, b) || nameCompare(a.name, b.name)) * way;
	});
}

// the entries whose name holds every word typed, any case
export function entryListFilter(entryList, text) {
	const wordList = nameKey(text).split(/\s+/).filter(Boolean);
	if (wordList.length === 0) return entryList;
	return entryList.filter((entry) => {
		const key = nameKey(entry.name);
		return wordList.every((word) => key.includes(word));
	});
}

// names a disk keeps for itself, and names that begin with a dot: left out unless hidden things are shown
const HIDDEN_NAME_LIST = ['@recycle', '.@__thumb', '$recycle.bin', 'system volume information', 'thumbs.db', 'desktop.ini', '#recycle'];
export const nameIsHidden = (name) => String(name ?? '').startsWith('.') || HIDDEN_NAME_LIST.includes(nameKey(name));

// a press on a name with Shift: every name between the one chosen before (anchor) and it
export function selectionRangeOf(nameList, anchor, name) {
	const from = nameList.indexOf(anchor);
	const to = nameList.indexOf(name);
	if (to < 0) return [];
	if (from < 0) return [name];
	return nameList.slice(Math.min(from, to), Math.max(from, to) + 1);
}

// "name (2).ext": the first such name nothing has yet. isTaken(name): any case
export function nameBothOf(name, isTaken) {
	const ext = extOf(name);
	const stem = ext ? String(name).slice(0, -ext.length) : String(name);
	for (let count = 2; count < 10000; count += 1) {
		const next = `${stem} (${count})${ext ? String(name).slice(-ext.length) : ''}`;
		if (!isTaken(next)) return next;
	}
	return `${stem} (${Date.now()})${ext}`;
}

// the things coming into a folder that find one of their name there: [{ id, coming, there, bothName }]
// (the pairs of the kit's FileClashList). comingList: [{ name, size?, timeMs? }]
export function clashListOf(entryList, comingList) {
	const byKey = new Map(entryList.map((entry) => [nameKey(entry.name), entry]));
	const isTaken = (name) => byKey.has(nameKey(name)) || comingList.some((coming) => nameKey(coming.name) === nameKey(name));
	return comingList.map((coming) => {
		const there = byKey.get(nameKey(coming.name));
		if (!there) return null;
		return {
			id: coming.name,
			coming: { name: coming.name, size: coming.size, timeMs: coming.timeMs },
			there: { name: there.name, size: there.isDir ? undefined : there.size, timeMs: there.mtimeMs, isDir: Boolean(there.isDir) },
			bothName: nameBothOf(coming.name, isTaken),
		};
	}).filter(Boolean);
}

// what the service is told to do when something of that name is there: the choice of a pair of FileClashList
export const ON_EXIST_BY_CHOICE = Object.freeze({ replace: 'replace', both: 'rename', skip: 'refuse' });
