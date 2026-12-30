// A connection with its file access points as a file a person keeps (backup and restore): written as
// {name}.connection.yaml, read back, and said against what the account holds
// (../../doc/files.md#saved-as-files: the format is the page's own; no api of the service names it).
// Pure but for the package `yaml`: tested by
// file-connection-file.test.js.
//
//   kind: file-remote.connection
//   version: 1
//   name: NAS at home
//   folder: home
//   agent: raspi5                # a hint: the name of the agent it was of
//   connection: { kind: smb, host: 192.168.1.10, port: 445, user: someone, domain: "", isDirectOffered: true }
//   accessPointList:
//     - { name: Data, share: Data, path: "", isEditable: true, isDisabled: false }
//   # no password is ever written: it is typed again where the file is taken in
//
// The folders of the machine of an agent are one item too: connection: { kind: local }, its access points
// naming a path of that machine each. NO PASSWORD IS EVER WRITTEN, and one found in a file is never read.

import { Document, parse } from 'yaml';
import {
	CONNECTION_KIND_LIST, connectionDraftOf, connectionFieldsOf, connectionKindOf, connectionNameWhy, driveListOfConnection, driveListOfMachine, folderNormalize, folderPartList,
	FOLDER_DEPTH_MAX, machineNameOf,
} from './file-connection.js';
import { ACCESS_LOCAL, ACCESS_SMB, pathNormalize } from './file-format.js';

export const CONNECTION_FILE_KIND = 'file-remote.connection';
export const CONNECTION_FILE_VERSION = 1;
export const CONNECTION_FILE_EXTENSION = '.connection.yaml';
const COMMENT = ' no password is ever written: it is typed again where the file is taken in';

export const STATE_NEW = 'new';
export const STATE_SAME = 'same';
export const STATE_DIFFERS = 'differs';

const textOf = (value) => String(value ?? '').trim();

// an access point as a file says it: where it lies within its connection, its name, its setting
function pointOf(drive) {
	const access = drive.access ?? {};
	return {
		name: String(drive.name ?? ''), ...(access.kind === ACCESS_SMB ? { share: String(access.share ?? '') } : {}),
		path: access.kind === ACCESS_LOCAL ? String(access.path ?? '/') : pathNormalize(access.path),
		isEditable: drive.setting?.isEditable === true, isDisabled: drive.setting?.isDisabled === true,
	};
}

// the item of a connection (or, connection null, of the machine of an agent) as a file holds it
export function connectionFileOf({ connection = null, agent = null, driveList = [] }) {
	if (!connection) {
		return {
			kind: CONNECTION_FILE_KIND, version: CONNECTION_FILE_VERSION, name: machineNameOf(agent), folder: '', agent: String(agent?.name ?? ''),
			connection: { kind: ACCESS_LOCAL }, accessPointList: driveListOfMachine(agent?.agentId, driveList).map(pointOf),
		};
	}
	return {
		kind: CONNECTION_FILE_KIND, version: CONNECTION_FILE_VERSION, name: String(connection.name ?? ''), folder: folderNormalize(connection.folder), agent: String(agent?.name ?? ''),
		connection: { kind: connection.kind, ...connectionFieldsOf(connectionDraftOf(connection.kind, connection)), ...(connection.kind === ACCESS_SMB ? { isDirectOffered: connection.isDirectOffered !== false } : {}) },
		accessPointList: driveListOfConnection(connection, driveList).map(pointOf),
	};
}

// the text of the file: the connection and each access point on a line of its own
export function connectionFileTextOf(file) {
	const doc = new Document(file);
	const connection = doc.get('connection', true);
	if (connection) connection.flow = true;
	for (const item of doc.get('accessPointList', true)?.items ?? []) item.flow = true;
	return `${doc.toString({ lineWidth: 0 })}#${COMMENT}\n`;
}

// the name of the file of an item, without its extension: what no disk takes is left out
export const connectionFileStemOf = (name) => textOf(name).replace(/[/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '') || 'connection';

// a file read -> { file } | { why } (a sentence). Whatever it holds beyond what is written above is left out:
// a password above all
export function connectionFileRead(text) {
	let value;
	try {
		value = parse(String(text ?? ''));
	} catch (error) {
		return { why: `It is no YAML that reads (${String(error?.message ?? error).split('\n')[0].slice(0, 120)}).` };
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) return { why: 'It holds no connection.' };
	if (value.kind !== CONNECTION_FILE_KIND) return { why: 'It is no file of a connection (its kind is not file-remote.connection).' };
	if (Number(value.version) > CONNECTION_FILE_VERSION) return { why: `It was written by a later version (${value.version}): this page reads version ${CONNECTION_FILE_VERSION}.` };
	const said = value.connection && typeof value.connection === 'object' ? value.connection : {};
	const kind = String(said.kind ?? '');
	if (kind !== ACCESS_LOCAL && !CONNECTION_KIND_LIST.includes(kind)) return { why: `Its connection is of a kind this page does not know (${kind || 'none'}).` };
	const folder = folderNormalize(value.folder);
	if (folderPartList(folder).length > FOLDER_DEPTH_MAX) return { why: `Its folder nests deeper than ${FOLDER_DEPTH_MAX}.` };
	const name = textOf(value.name);
	if (kind !== ACCESS_LOCAL && connectionNameWhy(name)) return { why: `Its name cannot be given: ${connectionNameWhy(name)}` };
	const pointList = [];
	for (const one of Array.isArray(value.accessPointList) ? value.accessPointList : []) {
		if (!one || typeof one !== 'object') continue;
		const share = textOf(one.share);
		if (kind === ACCESS_SMB && !share) return { why: `The access point ${textOf(one.name) || '(unnamed)'} names no share.` };
		const path = kind === ACCESS_LOCAL ? `/${pathNormalize(one.path)}` : pathNormalize(one.path);
		pointList.push({
			name: textOf(one.name) || path.split('/').pop() || share || 'Access point', ...(kind === ACCESS_SMB ? { share } : {}), path,
			isEditable: one.isEditable === true, isDisabled: one.isDisabled === true,
		});
	}
	const connection = kind === ACCESS_LOCAL ? { kind } : { kind, ...connectionFieldsOf(connectionDraftOf(kind, said)), ...(kind === ACCESS_SMB ? { isDirectOffered: said.isDirectOffered !== false } : {}) };
	return { file: { kind: CONNECTION_FILE_KIND, version: CONNECTION_FILE_VERSION, name, folder, agent: textOf(value.agent), connection, accessPointList: pointList } };
}

// ----------------------------------------------------- a file against what is there

const fieldsSame = (one, other) => JSON.stringify(Object.entries(one).sort()) === JSON.stringify(Object.entries(other).sort());
const fieldsOf = (connection) => ({ kind: connection.kind, ...connectionFieldsOf(connectionDraftOf(connection.kind, connection)), ...(connection.kind === ACCESS_SMB ? { isDirectOffered: connection.isDirectOffered !== false } : {}) });
const pointKeyOf = (point) => `${String(point.share ?? '').toLowerCase()}\n${pathNormalize(point.path)}`;

// each access point of a file against those there: [{ …point, state: new | same | differs, driveId ('' new) }]
function pointListAgainst(pointList, driveThereList) {
	const thereByKey = new Map(driveThereList.map((drive) => [pointKeyOf(pointOf(drive)), drive]));
	return pointList.map((point) => {
		const drive = thereByKey.get(pointKeyOf(point));
		if (!drive) return { ...point, state: STATE_NEW, driveId: '' };
		const there = pointOf(drive);
		const isSame = there.name === point.name && there.isEditable === point.isEditable && there.isDisabled === point.isDisabled;
		return { ...point, state: isSame ? STATE_SAME : STATE_DIFFERS, driveId: drive.driveId };
	});
}

// the agent a file is taken by, to start with: the one of its name, else the one the connection here is of,
// else the first that answers, else the first
export function importAgentIdOf(file, { agentList = [], there = null } = {}) {
	const hinted = agentList.find((agent) => agent.name === file.agent);
	return hinted?.agentId ?? there?.agentId ?? agentList.find((agent) => agent.isOnline)?.agentId ?? agentList[0]?.agentId ?? '';
}

// a file against what the account holds, for the agent that would take it:
//   { state: new | same | differs, there (the connection of its name in its folder, null: none), canChange (the
//     one here may be made as the file says: the same kind, the same agent), pointList, says }
// a connection is the same by its name and its folder; the folders of a machine by the agent
export function importRowOf(file, { connectionList = [], driveList = [], agentId = '' } = {}) {
	if (file.connection.kind === ACCESS_LOCAL) {
		const pointList = pointListAgainst(file.accessPointList, driveListOfMachine(agentId, driveList));
		const state = pointList.every((point) => point.state === STATE_SAME) ? STATE_SAME : pointList.some((point) => point.state !== STATE_NEW) ? STATE_DIFFERS : STATE_NEW;
		return { state: pointList.length === 0 ? STATE_SAME : state, there: null, canChange: true, pointList, says: pointList.length === 0 ? 'It names no folder.' : '' };
	}
	const there = connectionList.find((one) => !one.isLegacy && one.name === file.name && folderNormalize(one.folder) === file.folder) ?? null;
	if (!there) return { state: STATE_NEW, there: null, canChange: false, pointList: pointListAgainst(file.accessPointList, []), says: '' };
	const pointList = pointListAgainst(file.accessPointList, driveListOfConnection(there, driveList));
	const isFieldsSame = fieldsSame(fieldsOf(there), file.connection);
	const isSame = isFieldsSame && pointList.every((point) => point.state === STATE_SAME);
	const canChange = there.kind === file.connection.kind && (!agentId || there.agentId === agentId);
	const says = isSame ? '' : !isFieldsSame && there.kind !== file.connection.kind ? `The one here is ${connectionKindOf(there.kind)?.label ?? there.kind}.` : !isFieldsSame ? 'Its address or its account differs.' : 'Its access points differ.';
	return { state: isSame ? STATE_SAME : STATE_DIFFERS, there, canChange, pointList, says };
}

// the name a connection taken in beside one of its name gets: its name with the first number none has
export function importNameOf(name, folder, connectionList) {
	const taken = new Set((connectionList ?? []).filter((one) => folderNormalize(one.folder) === folderNormalize(folder)).map((one) => String(one.name)));
	if (!taken.has(name)) return name;
	for (let count = 2; ; count += 1) if (!taken.has(`${name} ${count}`)) return `${name} ${count}`.slice(0, 64);
}
