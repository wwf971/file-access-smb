import { useEffect, useRef, useState } from 'react';
import { Check, File, FileArchive, FileCode, FileImage, FileMusic, FileText, FileVideo, Folder, HardDrive, Smartphone } from 'lucide-react';
import { sizeText } from '@wwf971/react-comp-misc/mui';
import { timeOfMs } from '@wwf971/react-comp-misc/mui/time-text.js';
import { SHOW_AUDIO, SHOW_IMAGE, SHOW_PDF, SHOW_TEXT, SHOW_VIDEO, extOf, showKindOf } from './file-format.js';
import { countText } from './file-words.js';

// The small pieces the views of the portal Files share: the mark of a thing by what it is, a box ticked,
// a state said in a word, a place with something to say in its middle; a size and a time as they are
// written everywhere (a time always with its zone); a long press; the width of the frame.

const ARCHIVE_EXT_LIST = ['.zip', '.7z', '.rar', '.tar', '.gz', '.bz2', '.xz', '.tgz', '.iso', '.dmg'];
const CODE_EXT_LIST = [
	'.json', '.yaml', '.yml', '.xml', '.toml', '.ini', '.conf', '.cfg', '.env', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.scss', '.html', '.htm', '.vue', '.svelte',
	'.py', '.sh', '.bash', '.zsh', '.bat', '.ps1', '.rb', '.go', '.rs', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift', '.php', '.lua', '.sql', '.tex', '.csv', '.tsv',
];

// whether the text of a file is code: drawn in a monospace face (the one place of the portal that has one)
export const nameIsCode = (name) => CODE_EXT_LIST.includes(extOf(name));

// what a thing is, for its mark: dir | image | video | audio | pdf | text | archive | code | other
export function markKindOf(entry) {
	if (entry?.isDir) return 'dir';
	const show = showKindOf(entry?.name);
	if (show === SHOW_TEXT) return nameIsCode(entry.name) ? 'code' : 'text';
	if ([SHOW_IMAGE, SHOW_VIDEO, SHOW_AUDIO, SHOW_PDF].includes(show)) return show;
	return ARCHIVE_EXT_LIST.includes(extOf(entry?.name)) ? 'archive' : 'other';
}

const ICON_BY_KIND = { dir: Folder, image: FileImage, video: FileVideo, audio: FileMusic, pdf: FileText, text: FileText, code: FileCode, archive: FileArchive, other: File, drive: HardDrive, device: Smartphone };

export function FileIcon({ kind = 'other', size = 20 }) {
	const Icon = ICON_BY_KIND[kind] ?? File;
	return <span className="fr-icon" data-kind={kind === 'code' ? 'text' : kind} aria-hidden="true"><Icon size={size} strokeWidth={1.6} /></span>;
}

export function Tick({ isOn, isShown = false }) {
	return <span className="fr-tick" data-on={isOn ? '' : undefined} data-shown={isShown ? '' : undefined} aria-hidden="true"><Check size={12} strokeWidth={3} /></span>;
}

// a state in a word. onClick: pressed, it switches what it says
export function StateChip({ tone, icon, children, title, onClick }) {
	if (onClick) return <button type="button" className="fr-chip" data-tone={tone} title={title} onClick={(event) => { event.stopPropagation(); onClick(event); }}>{icon}{children}</button>;
	return <span className="fr-chip" data-tone={tone} title={title}>{icon}{children}</span>;
}

// something said in the middle of a place: nothing here, not read, being read
export function Says({ title, says, isError = false, icon = null, children }) {
	return (
		<div className="fr-says" data-error={isError ? '' : undefined} role={isError ? 'alert' : 'status'}>
			{icon}
			{title ? <div className="fr-says-title">{title}</div> : null}
			{says ? <div className="fr-says-text">{says}</div> : null}
			{children}
		</div>
	);
}

export const sizeOf = (size) => sizeText(Number(size) || 0);
// a moment of a file, in the zone of this device: 2026-12-23 14:05 +09
export const timeOf = (ms) => (ms ? timeOfMs(ms) : '');

// the line under a name on a phone: what a folder holds, how large a file is
export function entrySaysOf(entry, count) {
	if (entry.isDir) return count === undefined || count === null ? '' : count < 0 ? '' : countText(count, 'item');
	return sizeOf(entry.size);
}

// a press held (a finger chooses a row by it). -> props for the element; onLong(event) once, and the
// click that would follow is swallowed
export function useLongPress(onLong, { ms = 480, moveMax = 10 } = {}) {
	const ref = useRef({ timer: null, x: 0, y: 0, isFired: false });
	useEffect(() => () => clearTimeout(ref.current.timer), []);
	const cancel = () => { clearTimeout(ref.current.timer); ref.current.timer = null; };
	return {
		onPointerDown: (event) => {
			if (event.pointerType === 'mouse') return;
			ref.current.isFired = false;
			ref.current.x = event.clientX;
			ref.current.y = event.clientY;
			cancel();
			ref.current.timer = setTimeout(() => {
				ref.current.isFired = true;
				try { navigator.vibrate?.(12); } catch { /* a device that does not shake */ }
				onLong(event);
			}, ms);
		},
		onPointerMove: (event) => {
			if (ref.current.timer && Math.hypot(event.clientX - ref.current.x, event.clientY - ref.current.y) > moveMax) cancel();
		},
		onPointerUp: cancel,
		onPointerCancel: cancel,
		onPointerLeave: cancel,
		// the click after a long press chose nothing more
		onClickCapture: (event) => {
			if (!ref.current.isFired) return;
			ref.current.isFired = false;
			event.stopPropagation();
			event.preventDefault();
		},
		onContextMenu: (event) => { if (ref.current.isFired || ref.current.timer) event.preventDefault(); },
	};
}

// whether the element is wide enough for a side panel beside what it shows
export function useWide(ref, widthMin = 760) {
	const [isWide, isWideSet] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= widthMin));
	useEffect(() => {
		const element = ref.current;
		if (!element || typeof ResizeObserver === 'undefined') return undefined;
		const observer = new ResizeObserver(() => isWideSet(element.clientWidth >= widthMin));
		observer.observe(element);
		isWideSet(element.clientWidth >= widthMin);
		return () => observer.disconnect();
	}, [ref, widthMin]);
	return isWide;
}

// the names of the rows in sight inside a scrolling box, told a moment after they came into it.
// rows carry data-name; onSight(nameList). rescanKey: anything that changes when the rows do
export function useInSight(boxRef, onSight, rescanKey) {
	const onSightRef = useRef(onSight);
	onSightRef.current = onSight;
	useEffect(() => {
		const box = boxRef.current;
		if (!box || typeof IntersectionObserver === 'undefined') return undefined;
		const seen = new Set();
		let timer = null;
		const tell = () => {
			timer = null;
			if (seen.size === 0) return;
			const nameList = [...seen];
			seen.clear();
			onSightRef.current(nameList);
		};
		const observer = new IntersectionObserver((entryList) => {
			for (const entry of entryList) if (entry.isIntersecting && entry.target.dataset.name !== undefined) seen.add(entry.target.dataset.name);
			if (seen.size && !timer) timer = setTimeout(tell, 140);
		}, { root: box, rootMargin: '200px 0px' });
		for (const row of box.querySelectorAll('[data-name]')) observer.observe(row);
		return () => { observer.disconnect(); clearTimeout(timer); };
	}, [boxRef, rescanKey]);
}
