// What the portal Files says: a refusal of the service as a sentence a person reads (never a code), a
// job and how far it is, a count, a size. Pure: tested by file-words.test.js.

import { JOB_BRING, JOB_COPY, JOB_DELETE, JOB_MOVE, JOB_TAKE, pathName } from './file-format.js';

const REASON_TEXT = {
	agentAway: 'The agent at home does not answer. The machine it runs on may be off, or off the network.',
	agentTimeout: 'The agent at home did not answer in time. Nothing was changed; try again.',
	agentOutdated: 'The agent at home is of a version that keeps no connections yet: update it on its machine first.',
	shareNeeded: 'Choose a shared folder of the connection first.',
	driveUnreached: 'The agent answers, but the folder of this access point does not.',
	driveDisabled: 'This access point is turned off: turn it on (its ⋯ on Home) to use it.',
	driveReadOnly: 'This access point is read only: Make editable, in its ⋯ on Home, lets it be changed.',
	accessReadOnly: 'The agent may not write where this access point lies.',
	targetExists: 'Something of that name is there already.',
	notText: 'This file is no text: it is not shown as one.',
	textSizeMax: 'This text is too long to be shown here: download it.',
	uploadSizeMax: 'This file is larger than an upload may be.',
	driveCountMax: 'Your account holds as many file access points as it may: remove one first.',
	directNotOffered: 'The connection of this access point does not offer direct mode.',
	connectionInUse: 'File access points are reached through this connection: remove them first, or with it.',
	connectionMissing: 'This connection is no longer there.',
	connectionCountMax: 'Your account holds as many connections as it may: remove one first.',
	folderBad: 'A folder cannot be named so, or nests too deep.',
	agentDiffer: 'These access points are reached by different agents: nothing is copied between them here.',
	linkNotDeep: 'This link shares the folder alone, not the folders in it.',
	linkApiNotAllowed: 'A link only reads.',
	linkUnknown: 'This link is not known. It may have been removed.',
	linkExpired: 'This link has ended.',
	linkRevoked: 'This link was revoked by its owner.',
	fileChanged: 'The file was changed elsewhere since it was read.',
	driveMissing: 'This access point is no longer there.',
	entryMissing: 'Nothing is there any more.',
	nameBad: 'This name cannot be given.',
	noKey: 'The address holds no key of a link.',
};

// why the agent did not reach the folder of an access point, where it says so (data.detail of driveUnreached):
// what is wrong with its connection, and where it is put right
const DETAIL_TEXT = {
	secretNeeded: 'The agent keeps no password for the connection of this access point: set it in Connections (Set password…).',
	accountRefused: 'The account or the password of its connection was refused: set the password again in Connections.',
	hostUnreached: 'Nothing answers at the address of its connection: the disk may be off, or off the network of the agent.',
	notSupported: 'The machine of the agent lacks what this kind of connection needs.',
	rootMissing: 'The machine of its connection answers, but the folder of this access point is not there any more.',
	securityRefused: 'The machine of its connection does not take the encryption asked for.',
};

// what whoever holds a public link is told, where it differs from what the owner is: a link knows no drive
const REASON_TEXT_LINK = {
	driveDisabled: 'This folder is not shared now: its owner turned it off. The link is kept, and opens the folder again when it is turned back on.',
};

// reasons after which asking again changes nothing
const REASON_FINAL_LIST = ['linkUnknown', 'linkExpired', 'linkRevoked', 'noKey', 'driveMissing'];

// -> { text, reason, code, isAway (the agent, not the thing asked), isFinal }
// isLink: said to whoever holds a public link
export function refusalOf(result, fallback = 'It did not work.', { isLink = false } = {}) {
	const code = Number(result?.code ?? -1);
	const reason = String(result?.data?.reason ?? '');
	const limit = String(result?.data?.limit ?? '');
	let text = (isLink ? REASON_TEXT_LINK[reason] : '') || (REASON_TEXT[reason] ?? REASON_TEXT[limit] ?? '');
	if (!text && code === -9) text = 'The service was not reached. Check the connection, then try again.';
	if (!text && code === -7) text = 'Sign in first.';
	if (!text && code === -6) text = 'Given up.';
	if (!text) text = String(result?.message ?? '').trim() || fallback;
	// what is wrong with its connection, where the agent says which; else what the disk said, passed on
	const detail = String(result?.data?.detail ?? '');
	if (reason === 'driveUnreached' && !isLink && DETAIL_TEXT[detail]) text = DETAIL_TEXT[detail];
	else if (reason === 'driveUnreached' && result?.message) text = `${text} (${String(result.message).slice(0, 200)})`;
	return { text, reason, code, isAway: reason === 'agentAway' || reason === 'agentTimeout', isFinal: REASON_FINAL_LIST.includes(reason) };
}

// what stands over the refusal of a link that opened nothing, in a few words
export function linkRefusalTitleOf(refusal) {
	if (refusal?.reason === 'driveDisabled') return 'Turned off by its owner';
	return refusal?.isFinal ? 'Nothing to read here' : 'The folder was not reached';
}

export const refusalNone = Object.freeze({ text: '', reason: '', code: 0, isAway: false, isFinal: false });

export const countText = (count, one, many = `${one}s`) => `${Number(count).toLocaleString('en-US')} ${count === 1 ? one : many}`;

// what a job is, in a few words: "Copy 3 items to Photos"
export function jobTitleOf(job) {
	const count = job.itemTotal || job.label?.count || 0;
	const what = job.label?.name ? job.label.name : count ? countText(count, 'item') : '';
	const to = job.label?.to ? ` to ${job.label.to}` : '';
	switch (job.kind) {
		case JOB_BRING: return `Bring ${what || pathName(job.current) || 'a file'} from home`;
		case JOB_TAKE: return `Upload ${what || 'a file'}${to}`;
		case JOB_COPY: return `Copy ${what}${to}`;
		case JOB_MOVE: return `Move ${what}${to}`;
		case JOB_DELETE: return `Delete ${what}`;
		default: return String(job.kind ?? 'A job');
	}
}

// how far a job is, 0..1; null when nothing says
export function jobPartOf(job) {
	if (job.state === 'done') return 1;
	if (job.byteTotal > 0) return Math.min(1, (job.byteDone ?? 0) / job.byteTotal);
	if (job.itemTotal > 0) return Math.min(1, (job.itemDone ?? 0) / job.itemTotal);
	return null;
}

export function jobSaysOf(job, sizeText = (size) => `${size} B`) {
	const failCount = job.result?.failList?.length ?? 0;
	if (job.state === 'waiting') return 'Waiting for the agent…';
	if (job.state === 'failed') return job.message || 'It failed.';
	if (job.state === 'cancelled') return 'Cancelled.';
	if (job.state === 'done') return failCount ? `Done, but ${countText(failCount, 'thing')} could not be done.` : 'Done.';
	const partList = [];
	if (job.byteTotal > 0) partList.push(`${sizeText(job.byteDone ?? 0)} of ${sizeText(job.byteTotal)}`);
	if (job.itemTotal > 1) partList.push(`${job.itemDone ?? 0} of ${job.itemTotal}`);
	if (job.current) partList.push(pathName(job.current));
	return partList.join(' · ') || 'Running…';
}

// how long ago, in a word or two (a span is no time: it carries no zone)
export function agoText(timeMs, nowMs = Date.now()) {
	const second = Math.max(0, Math.round((nowMs - timeMs) / 1000));
	if (second < 60) return 'just now';
	if (second < 3600) return `${Math.floor(second / 60)} min ago`;
	if (second < 86400) return `${Math.floor(second / 3600)} h ago`;
	return `${Math.floor(second / 86400)} d ago`;
}

// what a link gives, in a few words
export const linkGivesText = (link) => ((link?.permissionList ?? []).includes('deep') ? 'The folder and its subfolders' : 'The folder alone');
