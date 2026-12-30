import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { IconButton } from '@wwf971/react-comp-misc/mui/material.js';

// What was said last (../../doc/files.md#what-is-said): one line, gone by itself after a while (an error
// stays longer). It takes no press but on its ✕: what lies under it is pressed through it.
//
//   Notice       the line itself, placed by whoever draws it (over the whole frame: over a file shown)
//   NoticeSlot   the same just above the foot of a folder: over the bars of what is chosen and of what
//                waits to be pasted, however many there are, never over the way to another folder
export const Notice = observer(function Notice({ store }) {
	const notice = store.notice;
	useEffect(() => {
		if (!notice) return undefined;
		const timer = setTimeout(() => { if (store.notice === notice) store.noticeClear(); }, notice.tone === 'error' ? 9000 : 4200);
		return () => clearTimeout(timer);
	}, [store, notice]);
	if (!notice) return null;
	return (
		<div className="fr-notice">
			<div className="fr-notice-box" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
				{notice.tone === 'error' ? <CircleAlert size={16} /> : notice.tone === 'success' ? <CircleCheck size={16} /> : null}
				<span>{notice.text}</span>
				<IconButton size="small" aria-label="Close" onClick={store.noticeClear}><X size={14} /></IconButton>
			</div>
		</div>
	);
});

export const NoticeSlot = observer(function NoticeSlot({ store }) {
	if (store.viewer) return null;
	return <div className="fr-notice-slot"><Notice store={store} /></div>;
});
