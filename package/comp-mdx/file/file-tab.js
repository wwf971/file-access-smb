// A tab of the portal Files and where it has been: each tab goes back and forward on its own, as a tab
// of a browser does. And a place as the address of a portal keeps it. Pure: tested by file-tab.test.js.
//
//   a place     { driveId, path }       driveId '' is Home (no drive): its path is ''
//   a tab       { id, driveId, path, backList: [place], forwardList: [place] }
//   the address {driveId}/{path}        '' for Home; a link: {key}/{path} (the key in the place of the drive)

import { pathNormalize } from './file-format.js';

export const HISTORY_MAX = 60;

export const placeOf = (driveId, path = '') => ({ driveId: String(driveId ?? ''), path: driveId ? pathNormalize(path) : '' });
export const placeIsHome = (place) => !place?.driveId;
export const placeIsSame = (a, b) => (a?.driveId ?? '') === (b?.driveId ?? '') && pathNormalize(a?.path) === pathNormalize(b?.path);
// the key of a folder wherever it is kept by its place (what was read of it, how it is listed)
export const placeKeyOf = (driveId, path = '') => `${driveId}:${pathNormalize(path)}`;

export function placeAtBuild(place) {
	if (placeIsHome(place)) return '';
	const path = pathNormalize(place.path);
	return path ? `${place.driveId}/${path}` : place.driveId;
}

export function placeAtRead(at) {
	const text = String(at ?? '').replace(/^\/+/, '');
	if (!text) return placeOf('');
	const index = text.indexOf('/');
	return index < 0 ? placeOf(text) : placeOf(text.slice(0, index), text.slice(index + 1));
}

export const tabMake = (id, place = placeOf('')) => ({ id, ...placeOf(place.driveId, place.path), backList: [], forwardList: [] });

// somewhere new: what Go back left to go forward to is dropped
export function tabGo(tab, place) {
	const next = placeOf(place.driveId, place.path);
	if (placeIsSame(tab, next)) return tab;
	return { ...tab, ...next, backList: [...tab.backList, placeOf(tab.driveId, tab.path)].slice(-HISTORY_MAX), forwardList: [] };
}

export const tabCanBack = (tab) => tab.backList.length > 0;
export const tabCanForward = (tab) => tab.forwardList.length > 0;

export function tabBack(tab) {
	if (!tabCanBack(tab)) return tab;
	const to = tab.backList[tab.backList.length - 1];
	return { ...tab, ...to, backList: tab.backList.slice(0, -1), forwardList: [placeOf(tab.driveId, tab.path), ...tab.forwardList].slice(0, HISTORY_MAX) };
}

export function tabForward(tab) {
	if (!tabCanForward(tab)) return tab;
	const to = tab.forwardList[0];
	return { ...tab, ...to, backList: [...tab.backList, placeOf(tab.driveId, tab.path)].slice(-HISTORY_MAX), forwardList: tab.forwardList.slice(1) };
}

// what the device kept of the tabs, read again: anything that is no tab is dropped
export function tabListRead(kept) {
	const placeRead = (one) => (one && typeof one === 'object' ? placeOf(one.driveId, one.path) : null);
	const tabList = (Array.isArray(kept?.tabList) ? kept.tabList : []).map((one) => {
		if (!one || typeof one.id !== 'string' || !one.id) return null;
		return {
			id: one.id, ...placeOf(one.driveId, one.path),
			backList: (Array.isArray(one.backList) ? one.backList : []).map(placeRead).filter(Boolean).slice(-HISTORY_MAX),
			forwardList: (Array.isArray(one.forwardList) ? one.forwardList : []).map(placeRead).filter(Boolean).slice(0, HISTORY_MAX),
		};
	}).filter(Boolean);
	const activeId = tabList.some((tab) => tab.id === kept?.activeId) ? kept.activeId : tabList[0]?.id ?? '';
	return { tabList, activeId };
}

// a drive went: its tabs go Home, and no history leads to it
export function tabDriveDrop(tab, isDriveKnown) {
	const keep = (place) => placeIsHome(place) || isDriveKnown(place.driveId);
	const here = keep(tab) ? {} : placeOf('');
	return { ...tab, ...here, backList: tab.backList.filter(keep), forwardList: tab.forwardList.filter(keep) };
}
