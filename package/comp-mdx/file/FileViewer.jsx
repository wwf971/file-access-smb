import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, Download, Info, RefreshCw, Save, Undo2 } from 'lucide-react';
import { Button, CircularProgress, IconButton, LinearProgress, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { SHOW_AUDIO, SHOW_IMAGE, SHOW_OTHER, SHOW_PDF, SHOW_TEXT, SHOW_VIDEO } from './file-format.js';
import { FilmPlayer } from '@wwf971/react-comp-misc/mui/FilmPlayer.jsx';
import { WhyMark } from '@wwf971/react-comp-misc/mui/WhyMark.jsx';
import { ZoomStage } from '@wwf971/react-comp-misc/mui/ZoomStage.jsx';
import { EditSwitch } from './FileEdit.jsx';
import { FileIcon, Says, markKindOf, nameIsCode, sizeOf, timeOf } from './file-ui.jsx';

// A file shown inside the portal (../../doc/files.md#a-file-shown): over the whole frame, with its name,
// the way back, and what its kind needs. A picture, a film, a sound and a document are stepped through
// with the others of their folder: the one shown follows the finger sideways, with the one before or
// after beside it, and settles on whichever is nearer (the arrows and the buttons at the sides step
// too). A picture and a film are looked at closely (the kit's ZoomStage: two fingers, the wheel, two taps):
// while one is larger than the frame a drag carries it and nothing is stepped. A film is played by the kit's
// FilmPlayer (its controls go away, a frame at a time), a sound by the browser, from the address the source
// answered (a large one brought through the cloud says how far it is first); a pdf is drawn by pdf.js where the host hands it (the web view of a phone shows none), else by the
// browser; a text is read, and typed in where the drive is changed now; anything else says what it is.
// What is shown comes from what the device kept of it (file-cache.js); ↻ reads it again from the disk.

// a swipe settles on the next one when it went this part of the width, or was let go this fast (px / ms)
const SWIPE_PART = 0.22;
const SWIPE_SPEED = 0.45;
const SWIPE_LOCK = 9;
const SLIDE_MS = 240;
// the room between the one shown and the one beside it, in px
const SLIDE_GAP = 16;

// a picture, looked at closely. onScale says its scale to whoever decides whether a drag sideways is a step
// (the pager): at its own size, the pager's
function ImageView({ url, thumb, name, isActive, onScale }) {
	const imageRef = useRef(null);
	const thumbRef = useRef(null);
	const [isLoaded, isLoadedSet] = useState(false);
	useEffect(() => { isLoadedSet(false); }, [url]);
	const naturalOf = () => {
		const image = imageRef.current?.naturalWidth ? imageRef.current : thumbRef.current;
		return image?.naturalWidth ? { width: image.naturalWidth, height: image.naturalHeight } : null;
	};
	return (
		<ZoomStage naturalOf={naturalOf} isActive={isActive} onScale={onScale}>
			{/* the small picture the folder holds stands in its place until its own bytes are drawn */}
			{thumb && !isLoaded ? <img ref={thumbRef} className="fr-viewer-picture" data-thumb="" src={thumb} alt="" draggable={false} /> : null}
			{url ? <img ref={imageRef} className="fr-viewer-picture" src={url} alt={name} draggable={false} onLoad={() => isLoadedSet(true)} style={{ opacity: isLoaded ? 1 : 0 }} /> : null}
		</ZoomStage>
	);
}

// a pdf drawn by pdf.js: a canvas a page, each drawn when it comes near what is in sight
function PdfPages({ url, pdfLoad }) {
	const boxRef = useRef(null);
	const [state, stateSet] = useState({ status: 'loading', message: '', pageCount: 0 });
	const docRef = useRef(null);
	useEffect(() => {
		let isOver = false;
		let task = null;
		stateSet({ status: 'loading', message: '', pageCount: 0 });
		(async () => {
			try {
				const pdfjs = await pdfLoad();
				task = pdfjs.getDocument({ url });
				const doc = await task.promise;
				if (isOver) { void doc.destroy?.(); return; }
				docRef.current = doc;
				stateSet({ status: 'ready', message: '', pageCount: doc.numPages });
			} catch (error) {
				if (!isOver) stateSet({ status: 'error', message: String(error?.message ?? error), pageCount: 0 });
			}
		})();
		return () => { isOver = true; try { task?.destroy?.(); } catch { /* a task that ended */ } docRef.current = null; };
	}, [url, pdfLoad]);
	useEffect(() => {
		const box = boxRef.current;
		const doc = docRef.current;
		if (state.status !== 'ready' || !box || !doc) return undefined;
		const drawn = new Set();
		const draw = async (canvas) => {
			const number = Number(canvas.dataset.page);
			if (drawn.has(number)) return;
			drawn.add(number);
			try {
				const page = await doc.getPage(number);
				const width = Math.max(120, box.clientWidth - 16);
				const base = page.getViewport({ scale: 1 });
				const ratio = Math.min(2, window.devicePixelRatio || 1);
				const viewport = page.getViewport({ scale: Math.min(2.2, width / base.width) * ratio });
				canvas.width = viewport.width;
				canvas.height = viewport.height;
				canvas.style.width = `${viewport.width / ratio}px`;
				canvas.style.height = `${viewport.height / ratio}px`;
				await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise;
			} catch {
				drawn.delete(number);
			}
		};
		const observer = new IntersectionObserver((list) => { for (const one of list) if (one.isIntersecting) void draw(one.target); }, { root: box, rootMargin: '600px 0px' });
		for (const canvas of box.querySelectorAll('canvas')) observer.observe(canvas);
		return () => observer.disconnect();
	}, [state.status, state.pageCount]);
	if (state.status === 'loading') return <Says title="Opening the document…"><CircularProgress size={18} /></Says>;
	if (state.status === 'error') return <Says title="The document was not drawn" says={state.message} isError />;
	return (
		<div className="fr-viewer-pdf" ref={boxRef}>
			{Array.from({ length: state.pageCount }, (unused, index) => <canvas key={index} data-page={index + 1} width={612} height={792} style={{ width: 'min(612px, calc(100% - 16px))', aspectRatio: '612 / 792' }} aria-label={`Page ${index + 1}`} />)}
		</div>
	);
}

// a file brought from home through the cloud: how far it is, and a way to give up
function Bringing({ progress, onCancel }) {
	const part = progress?.byteTotal > 0 ? Math.min(100, Math.round(progress.byteDone * 100 / progress.byteTotal)) : null;
	return (
		<div className="fr-bring" role="status">
			<div>Bringing it from home…{part === null ? '' : ` ${part} %`}</div>
			<LinearProgress variant={part === null ? 'indeterminate' : 'determinate'} value={part ?? undefined} />
			{progress?.byteTotal > 0 ? <div style={{ opacity: 0.7 }}>{sizeOf(progress.byteDone)} of {sizeOf(progress.byteTotal)}</div> : null}
			{onCancel ? <Button size="small" onClick={onCancel}>Cancel</Button> : null}
		</div>
	);
}

const TextView = observer(function TextView({ store, viewer }) {
	const canChange = store.canChange(viewer.driveId);
	const isCode = nameIsCode(viewer.name);
	if (!canChange) return <pre className="fr-viewer-text" data-code={isCode ? '' : undefined} tabIndex={0}>{viewer.text}</pre>;
	return (
		<textarea className="fr-viewer-text" data-code={isCode ? '' : undefined} value={viewer.draft ?? viewer.text} spellCheck={false} aria-label={`The text of ${viewer.name}`}
			onChange={(event) => store.viewerTextSet(event.target.value)}
			onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void store.viewerSave(); } }} />
	);
});

// one thing of the pager: the one shown, or the one before or after it (isActive false: drawn at rest,
// nothing of it played or read that would cost while it is not looked at)
const MediaSlide = observer(function MediaSlide({ store, slide, isActive, onScale }) {
	const media = store.mediaOf(slide.driveId, slide.path);
	const thumb = slide.kind === SHOW_IMAGE ? store.thumbOf(slide.driveId, slide.path) : '';
	const status = media?.status ?? 'loading';
	if (status === 'error') {
		if (!isActive) return <div className="fr-viewer-rest"><FileIcon kind={markKindOf(slide.entry)} size={56} /><div className="fr-viewer-card-name">{slide.name}</div></div>;
		return (
			<Says title={media.refusal.isAway ? 'The agent at home does not answer' : 'This file is not shown'} says={media.refusal.isAway ? 'The machine it runs on may be off, or off the network. Try again when it is back.' : media.refusal.text} isError>
				<Button size="small" onClick={store.viewerReload}>Try again</Button>
			</Says>
		);
	}
	if (slide.kind === SHOW_IMAGE) {
		return (
			<>
				<ImageView url={status === 'ready' ? media.url : ''} thumb={thumb} name={slide.name} isActive={isActive} onScale={onScale} />
				{status === 'bringing' && isActive ? <div className="fr-viewer-over"><Bringing progress={media.progress} onCancel={() => store.viewerClose()} /></div> : null}
				{status === 'loading' && isActive && !thumb ? <div className="fr-viewer-over"><CircularProgress size={22} color="inherit" /></div> : null}
				{status === 'loading' && isActive && thumb ? <div className="fr-viewer-busy"><CircularProgress size={16} color="inherit" /></div> : null}
			</>
		);
	}
	// what is not the one shown stands at rest: its mark and its name
	if (!isActive) return <div className="fr-viewer-rest"><FileIcon kind={markKindOf(slide.entry)} size={56} /><div className="fr-viewer-card-name">{slide.name}</div></div>;
	if (status === 'bringing') return <Bringing progress={media.progress} onCancel={() => store.viewerClose()} />;
	if (status !== 'ready') return <Says title="Asking for the file…"><CircularProgress size={18} color="inherit" /></Says>;
	if (slide.kind === SHOW_VIDEO) {
		// the web view of an app gives no page the whole screen: no button that would do nothing
		return <FilmPlayer src={media.url} label={slide.name} onScale={onScale} isKeyed={!store.dialog} isFullScreen={!store.deviceHost} errorAction={<Button size="small" onClick={store.viewerReload}>Try again</Button>} />;
	}
	if (slide.kind === SHOW_AUDIO) return <div className="fr-viewer-audio"><FileIcon kind="audio" size={72} /><audio src={media.url} controls autoPlay /></div>;
	return store.host.pdfLoad ? <PdfPages url={media.url} pdfLoad={store.host.pdfLoad} /> : <iframe className="fr-viewer-frame" src={media.url} title={slide.name} />;
});

// the one shown with the one before and the one after beside it, on a strip that follows the finger
// sideways and settles on whichever is nearer. the strip moves by its transform alone (nothing is drawn
// again while it moves); a step changes which three are on it, each kept by its path, so the one that
// comes into the middle is the element that was beside it: its picture is there already
const MediaPager = observer(function MediaPager({ store }) {
	const viewer = store.viewer;
	const boxRef = useRef(null);
	const stripRef = useRef(null);
	const zoomRef = useRef(1);
	const drag = useRef(null);
	const settleRef = useRef(null);
	const isMovedRef = useRef(false);
	const before = store.viewerNear(-1);
	const after = store.viewerNear(1);
	const slideList = [before ? { ...before, offset: -1 } : null, { driveId: viewer.driveId, path: viewer.path, name: viewer.name, entry: viewer.entry, kind: viewer.kind, offset: 0 }, after ? { ...after, offset: 1 } : null].filter(Boolean);
	const stripSet = (x, isAnimated) => {
		const strip = stripRef.current;
		if (!strip) return;
		strip.style.transition = isAnimated ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.3, 1)` : 'none';
		strip.style.transform = `translate3d(${x}px, 0, 0)`;
	};
	// another one is shown: the strip is back at rest in the same frame its slides were moved
	useLayoutEffect(() => {
		zoomRef.current = 1;
		stripSet(0, false);
		// asked on while the last step was still sliding: the next slide begins from here
		if (!settleRef.current || !boxRef.current) return;
		void stripRef.current.offsetWidth;
		stripSet(-settleRef.current.delta * (boxRef.current.clientWidth + SLIDE_GAP), true);
	}, [viewer.path, viewer.driveId]);
	useEffect(() => () => { if (settleRef.current) clearTimeout(settleRef.current.timer); }, []);
	// a strip still sliding is there at once: whoever swipes on is never held up by it
	const settleNow = () => {
		const settle = settleRef.current;
		if (!settle) return;
		clearTimeout(settle.timer);
		settleRef.current = null;
		store.viewerStep(settle.delta);
	};
	// the strip slides a whole width, then the store steps: what was beside is now the one shown
	const go = (delta) => {
		settleNow();
		const width = boxRef.current?.clientWidth ?? 0;
		const near = store.viewerNear(delta);
		if (!near || !width) { stripSet(0, true); return; }
		stripSet(-delta * (width + SLIDE_GAP), true);
		settleRef.current = { delta, timer: setTimeout(settleNow, SLIDE_MS) };
	};
	useEffect(() => {
		const onKey = (event) => {
			if (store.dialog) return;
			if (event.target instanceof Element && event.target.closest('input, textarea') !== null) return;
			if (event.key === 'ArrowLeft') go(-1);
			else if (event.key === 'ArrowRight') go(1);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [store]);
	// a swipe taken by the strip is said to be taken: the browser of a phone else makes a fling of its own of
	// it, and swallows the tap that follows
	useEffect(() => {
		const box = boxRef.current;
		const onTouchMove = (event) => { if (event.cancelable && drag.current?.isLocked) event.preventDefault(); };
		box.addEventListener('touchmove', onTouchMove, { passive: false });
		return () => box.removeEventListener('touchmove', onTouchMove);
	}, []);
	// one finger, the first one down, on something at its own size: that drag is the strip's. a second finger
	// scales what is shown, and what has a drag of its own (the bar of a film, of a sound) keeps it
	const onPointerDown = (event) => {
		if (!event.isPrimary) { if (drag.current) { drag.current = null; stripSet(0, true); } return; }
		drag.current = null;
		isMovedRef.current = false;
		if ((event.pointerType === 'mouse' && event.button !== 0) || event.target.closest('[data-gesture-own], audio, .fr-viewer-step')) return;
		settleNow();
		drag.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, timeMs: Date.now(), isLocked: false, x: 0 };
	};
	const onPointerMove = (event) => {
		const now = drag.current;
		if (!now || now.id !== event.pointerId) return;
		const dx = event.clientX - now.startX;
		const dy = event.clientY - now.startY;
		if (!now.isLocked) {
			if (zoomRef.current > 1.01) { drag.current = null; return; }
			if (Math.abs(dy) > SWIPE_LOCK && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
			if (Math.abs(dx) < SWIPE_LOCK) return;
			now.isLocked = true;
			isMovedRef.current = true;
			// a mouse that leaves the frame goes on dragging; a finger is held by what it came down on already,
			// and stays so: taken from there, a second finger would find only itself to scale with
			if (event.pointerType === 'mouse') { try { boxRef.current?.setPointerCapture?.(event.pointerId); } catch { /* a pointer that is gone */ } }
		}
		// past either end the strip gives a little, and comes back
		const isEnd = (dx > 0 && !before) || (dx < 0 && !after);
		now.x = isEnd ? dx * 0.28 : dx;
		stripSet(now.x, false);
	};
	const onPointerUp = (event) => {
		const now = drag.current;
		if (!now || now.id !== event.pointerId) return;
		drag.current = null;
		if (!now.isLocked) return;
		// taken by the browser (a document scrolled): never a step
		if (event.type === 'pointercancel') { stripSet(0, true); return; }
		const width = boxRef.current?.clientWidth ?? 1;
		const speed = Math.abs(now.x) / Math.max(1, Date.now() - now.timeMs);
		const isFar = Math.abs(now.x) > width * SWIPE_PART || (speed > SWIPE_SPEED && Math.abs(now.x) > 24);
		if (isFar) go(now.x < 0 ? 1 : -1);
		else stripSet(0, true);
	};
	const index = store.viewerIndex;
	const count = store.viewerSiblingList.length;
	return (
		<div className="fr-pager" data-kind={viewer.kind} ref={boxRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
			onClickCapture={(event) => { if (isMovedRef.current) { isMovedRef.current = false; event.stopPropagation(); event.preventDefault(); } }}>
			<div className="fr-pager-strip" ref={stripRef}>
				{slideList.map((slide) => (
					<div key={slide.path} className="fr-pager-slide" data-kind={slide.kind} style={{ transform: `translate3d(calc(${slide.offset} * (100% + ${SLIDE_GAP}px)), 0, 0)` }} aria-hidden={slide.offset !== 0}>
						<MediaSlide store={store} slide={slide} isActive={slide.offset === 0} onScale={slide.offset === 0 ? (scale) => { zoomRef.current = scale; } : undefined} />
					</div>
				))}
			</div>
			{count > 1 ? (
				<>
					{before ? <div className="fr-viewer-step" data-way="before"><IconButton aria-label="The one before" onClick={() => go(-1)}><ChevronLeft size={22} /></IconButton></div> : null}
					{after ? <div className="fr-viewer-step" data-way="after"><IconButton aria-label="The one after" onClick={() => go(1)}><ChevronRight size={22} /></IconButton></div> : null}
					<div className="fr-viewer-count">{index + 1} of {count}</div>
				</>
			) : null}
		</div>
	);
});

const MEDIA_KIND_LIST = [SHOW_IMAGE, SHOW_VIDEO, SHOW_AUDIO, SHOW_PDF];

export const FileViewer = observer(function FileViewer({ store, isWide }) {
	const viewer = store.viewer;
	useEffect(() => {
		if (!viewer) return undefined;
		const onKey = (event) => { if (!store.dialog && event.key === 'Escape') { event.stopPropagation(); store.viewerClose(); } };
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [store, viewer !== null]);
	if (!viewer) return null;
	const isMedia = MEDIA_KIND_LIST.includes(viewer.kind);
	const isDark = isMedia && viewer.kind !== SHOW_PDF;
	const isDirty = store.viewerIsDirty;
	const canChange = store.canChange(viewer.driveId);
	const changeWhy = store.changeWhy(viewer.driveId);
	const item = store.itemOf(viewer.driveId, viewer.path, viewer.entry);
	const media = isMedia ? store.mediaOf(viewer.driveId, viewer.path) : null;
	// on a device that shows its own storage, a file is kept by copying it there; a browser downloads it
	const takeButton = store.isLink || !store.deviceHost
		? <Tooltip title="Download" disableInteractive><IconButton aria-label="Download" onClick={() => store.download([item])}><Download size={17} /></IconButton></Tooltip>
		: <Tooltip title="Copy: then open the folder it goes to, on an access point or on this device" disableInteractive><IconButton aria-label="Copy" onClick={() => { store.clipboardAdd('copy', [item]); store.viewerClose(); }}><Copy size={17} /></IconButton></Tooltip>;
	let body = null;
	if (isMedia) body = <MediaPager store={store} />;
	else if (viewer.status === 'loading') body = <Says title="Reading the text…"><CircularProgress size={18} color="inherit" /></Says>;
	else if (viewer.status === 'error') {
		body = (
			<Says title={viewer.refusal.isAway ? 'The agent at home does not answer' : 'This file is not shown'} says={viewer.refusal.isAway ? 'The machine it runs on may be off, or off the network. Try again when it is back.' : viewer.refusal.text} isError>
				{viewer.refusal.reason === 'notText' || viewer.refusal.reason === 'textSizeMax' ? null : <Button size="small" onClick={store.viewerReload}>Try again</Button>}
			</Says>
		);
	} else if (viewer.kind === SHOW_TEXT) {
		body = <TextView store={store} viewer={viewer} />;
	} else {
		body = (
			<div className="fr-viewer-card">
				<FileIcon kind={markKindOf(viewer.entry)} size={56} />
				<div className="fr-viewer-card-name">{viewer.name}</div>
				<div className="fr-says-text">{sizeOf(viewer.entry.size)}{viewer.entry.mtimeMs ? ` · changed ${timeOf(viewer.entry.mtimeMs)}` : ''}</div>
				<div className="fr-says-text">A file of this kind is not shown here.</div>
			</div>
		);
	}
	const sub = [viewer.kind === SHOW_OTHER ? '' : sizeOf(viewer.entry.size), timeOf(viewer.entry.mtimeMs), media?.isKept ? 'kept on this device' : ''].filter(Boolean).join(' · ');
	const isReady = isMedia ? media?.status === 'ready' : viewer.status === 'ready';
	return (
		<div className="fr-viewer" data-dark={isDark ? '' : undefined} role="dialog" aria-label={viewer.name}>
			<div className="fr-viewer-bar">
				<Tooltip title="Back to the folder" disableInteractive><IconButton aria-label="Back to the folder" onClick={() => store.viewerClose()}><ArrowLeft size={19} /></IconButton></Tooltip>
				<div className="fr-viewer-name">
					<span className="fr-viewer-name-main" title={viewer.path}>{isDirty ? '● ' : ''}{viewer.name}</span>
					<span className="fr-viewer-name-sub">{isDirty ? 'Not saved' : sub}</span>
				</div>
				{viewer.kind === SHOW_TEXT && viewer.status === 'ready' && !store.isLink ? <EditSwitch store={store} isIconOnly /> : null}
				{viewer.kind === SHOW_TEXT && viewer.status === 'ready' && !store.isLink && !canChange ? <WhyMark why={`This text is only read now. ${changeWhy}`} label="Why this text is not typed in" placement="bottom" /> : null}
				{viewer.kind === SHOW_TEXT && viewer.status === 'ready' && canChange ? (
					<>
						{isDirty ? <Tooltip title="Give up what was typed" disableInteractive><IconButton aria-label="Give up what was typed" onClick={() => store.dialogOpen({ kind: 'discard', after: 'stay' })}><Undo2 size={17} /></IconButton></Tooltip> : null}
						<Button size="small" variant="contained" disabled={!isDirty || viewer.isSaving} startIcon={viewer.isSaving ? <CircularProgress size={13} color="inherit" /> : <Save size={14} />} onClick={() => store.viewerSave()}>Save</Button>
					</>
				) : null}
				{isReady && viewer.kind !== SHOW_OTHER && !isDirty ? (
					<Tooltip title="Read it again from the disk (what this device kept of it is dropped)" disableInteractive><IconButton aria-label="Read it again from the disk" onClick={store.viewerReload}><RefreshCw size={16} /></IconButton></Tooltip>
				) : null}
				{store.host.viewerActionOf?.(viewer, store) ?? null}
				{isWide || viewer.kind !== SHOW_TEXT ? <Tooltip title="Details" disableInteractive><IconButton aria-label="Details" onClick={() => store.dialogOpen({ kind: 'details', item })}><Info size={17} /></IconButton></Tooltip> : null}
				{takeButton}
			</div>
			<div className="fr-viewer-body">{body}</div>
		</div>
	);
});
