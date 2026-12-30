// What the portals of the package share that is no state: its names, a path and its parts, the key a
// public link's address carries, and what kind of thing a file is by its name. Pure: tested by
// file-format.test.js.

export const PACKAGE_NAME = 'file-remote';
// the name of the service template the page relies on (.doc-page/service.yaml: requireList)
export const TEMPLATE_NAME = 'file-remote';
// the names of the portals of the type (../../type.yaml)
export const PORTAL_FILES = 'files';
export const PORTAL_MANAGE = 'manage';
export const PORTAL_SHARED = 'shared';

// the storage of the device the portal runs on, as a drive (file-host.js: deviceHost)
export const DEVICE_DRIVE_ID = 'device';

export const ACCESS_SMB = 'smb';
export const ACCESS_FTP = 'ftp';
export const ACCESS_WEBDAV = 'webdav';
export const ACCESS_NFS = 'nfs';
export const ACCESS_LOCAL = 'local';

export const JOB_BRING = 'bring';
export const JOB_TAKE = 'take';
export const JOB_COPY = 'copy';
export const JOB_MOVE = 'move';
export const JOB_DELETE = 'delete';
export const JOB_STATE_END_LIST = Object.freeze(['done', 'failed', 'cancelled']);
export const jobIsEnded = (job) => JOB_STATE_END_LIST.includes(job?.state);

export const LINK_PERMISSION_READ = 'read';
export const LINK_PERMISSION_DEEP = 'deep';

// ------------------------------------------------------------------------------------ a path
// a path is of its drive: "/" between its names, none at either end, "" the root

export function pathNormalize(path) {
	return String(path ?? '').replace(/\\/g, '/').split('/').filter((part) => part && part !== '.').join('/');
}

export const pathJoin = (...partList) => pathNormalize(partList.filter((part) => part !== undefined && part !== null && part !== '').join('/'));

export function pathParent(path) {
	const text = pathNormalize(path);
	const index = text.lastIndexOf('/');
	return index < 0 ? '' : text.slice(0, index);
}

export function pathName(path) {
	const text = pathNormalize(path);
	return text.slice(text.lastIndexOf('/') + 1);
}

export const pathPartList = (path) => pathNormalize(path).split('/').filter(Boolean);

// whether inner is path itself or lies below it
export function pathIsWithin(inner, path) {
	const a = pathNormalize(inner);
	const b = pathNormalize(path);
	return b === '' || a === b || a.startsWith(`${b}/`);
}

// the suffix of a name, lowercase, with its dot ('' when it has none)
export function extOf(name) {
	const text = String(name ?? '');
	const index = text.lastIndexOf('.');
	return index <= 0 ? '' : text.slice(index).toLowerCase();
}

// what a name may not hold: what no disk takes
export const NAME_CHAR_FORBIDDEN = '/\\:*?"<>|';

// '' when a name may be given to a file or a folder, else why not
export function nameWhy(name) {
	const text = String(name ?? '');
	if (!text.trim()) return 'A name is needed.';
	if (text === '.' || text === '..') return 'This name is kept by every disk.';
	for (const char of NAME_CHAR_FORBIDDEN) if (text.includes(char)) return `A name holds no ${char}`;
	if (text.length > 240) return 'This name is too long.';
	if (/[. ]$/.test(text)) return 'A name does not end with a dot or a space.';
	return '';
}

// ------------------------------------------------------------------------- what a file is shown as

const IMAGE_EXT_LIST = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.ico'];
const AUDIO_EXT_LIST = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus'];
const VIDEO_EXT_LIST = ['.mp4', '.webm', '.ogv', '.mov', '.mkv', '.m4v'];
const TEXT_EXT_LIST = [
	'.txt', '.md', '.markdown', '.log', '.json', '.yaml', '.yml', '.xml', '.csv', '.tsv', '.ini', '.conf', '.cfg', '.toml', '.env',
	'.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.scss', '.html', '.htm', '.vue', '.svelte',
	'.py', '.sh', '.bash', '.zsh', '.bat', '.ps1', '.rb', '.go', '.rs', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift', '.php', '.lua', '.sql', '.tex', '.srt', '.vtt', '.gitignore',
];
// pictures a small picture is made of (thumbGet): what the agent's library reads
const THUMB_EXT_LIST = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];

export const SHOW_IMAGE = 'image';
export const SHOW_VIDEO = 'video';
export const SHOW_AUDIO = 'audio';
export const SHOW_PDF = 'pdf';
export const SHOW_TEXT = 'text';
export const SHOW_OTHER = 'other';

// how a file is shown inside the page: image | video | audio | pdf | text | other (not shown: downloaded)
export function showKindOf(name) {
	const ext = extOf(name);
	if (IMAGE_EXT_LIST.includes(ext)) return SHOW_IMAGE;
	if (VIDEO_EXT_LIST.includes(ext)) return SHOW_VIDEO;
	if (AUDIO_EXT_LIST.includes(ext)) return SHOW_AUDIO;
	if (ext === '.pdf') return SHOW_PDF;
	if (TEXT_EXT_LIST.includes(ext) || (ext === '' && /^(readme|license|makefile|dockerfile|\.[a-z]+rc)$/i.test(String(name ?? '')))) return SHOW_TEXT;
	return SHOW_OTHER;
}

export const isThumbOffered = (name) => THUMB_EXT_LIST.includes(extOf(name));

// ------------------------------------------------------------------------- the key of a public link
//   a link's key  {serviceId}.{token}   which space issued the link, and its token: ?link={key}

export const LINK_PARAM = 'link';
const KEY_PATTERN = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9]+)$/;

export function linkKeyRead(key) {
	const match = KEY_PATTERN.exec(String(key ?? '').trim());
	return match ? { serviceId: match[1], token: match[2] } : null;
}

export const linkKeyBuild = (serviceId, token) => (serviceId && token ? `${serviceId}.${token}` : '');

export function linkKeyOfSearchGet(search) {
	try {
		return new URLSearchParams(String(search ?? '')).get(LINK_PARAM) ?? '';
	} catch {
		return '';
	}
}

// the address whoever holds a link opens: the page of the portal Shared, with the key. sharedUrl may
// be relative (to base) and may carry a query of its own (the portal of the page), which is kept
export function sharedUrlBuild(sharedUrl, key, base) {
	if (!key || !sharedUrl) return '';
	let url;
	try {
		url = new URL(String(sharedUrl), base);
	} catch {
		return '';
	}
	url.searchParams.set(LINK_PARAM, key);
	// a place of the portal an earlier reader left in the address is not the visitor's
	url.searchParams.delete('at');
	return url.toString();
}
