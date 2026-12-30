import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Ban, Copy, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, CircularProgress, IconButton, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DetailDialog, FormDialog, StatusChip } from '@wwf971/react-comp-misc/mui';
import { linkGivesText } from './file-words.js';
import { Says, timeOf } from './file-ui.jsx';

// The public links of a folder, and every link of the space (../../doc/files.md#public-links): each
// with what it opens, what it gives (the folder alone, or the folders below it too), until when, its
// state by the clock, and its address to copy. A link is made and changed in a form; revoking and
// removing ask first. The service decides who opens what; this only shows it.

const DURATION_OFFER_LIST = [
	{ value: 3600, label: '1 hour' },
	{ value: 86400, label: '24 hours' },
	{ value: 604800, label: '7 days' },
	{ value: 2592000, label: '30 days' },
	{ value: 0, label: 'No end' },
];
const STATE_COLOR = { active: 'success', expired: 'warning', revoked: 'default' };
const STATE_LABEL = { active: 'Active', expired: 'Ended', revoked: 'Revoked' };

// a text put on the clipboard -> whether it was (a page that may not: a field chosen and copied the old way)
async function textCopy(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		try {
			const field = document.createElement('textarea');
			field.value = text;
			field.style.position = 'fixed';
			field.style.opacity = '0';
			document.body.appendChild(field);
			field.select();
			const isCopied = document.execCommand('copy');
			field.remove();
			return isCopied;
		} catch {
			return false;
		}
	}
}

const untilText = (link) => (link.timeExpireMs ? `until ${timeOf(link.timeExpireMs)}` : 'without end');

// the form of a link: made (link null) or changed
const LinkForm = observer(function LinkForm({ store, link, onClose }) {
	const [isDeep, isDeepSet] = useState(link ? (link.permissionList ?? []).includes('deep') : false);
	// a link changed keeps its validity unless another is chosen
	const [duration, durationSet] = useState(link ? 'keep' : 604800);
	const [note, noteSet] = useState(link?.note ?? '');
	const isPending = store.isPending('link');
	const run = async () => {
		const expire = duration === 'keep' ? undefined : duration === 0 ? 'none' : { durationSec: duration };
		const result = link ? await store.linkSet(link, { isDeep, expire, note }) : await store.linkCreate({ isDeep, expire, note });
		if (result.code === 0) onClose();
	};
	return (
		<FormDialog title={link ? 'Change the link' : `A link to ${store.linkPanel?.name || 'this folder'}`} width="xs"
			lead="Anyone holding the address reads the folder without an account. Nothing is changed through a link."
			actionLabel={link ? 'Change' : 'Make the link'} actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <Link2 size={15} />} isDisabled={isPending} onAction={run} onClose={onClose}>
			<div>
				<Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>What it opens</Typography>
				<ToggleButtonGroup exclusive size="small" fullWidth value={isDeep ? 'deep' : 'read'} onChange={(event, next) => { if (next) isDeepSet(next === 'deep'); }} aria-label="What the link opens">
					<ToggleButton value="read" title="Its files, and the names of its folders">This folder</ToggleButton>
					<ToggleButton value="deep" title="The folders below it too, all the way down">Its subfolders too</ToggleButton>
				</ToggleButtonGroup>
			</div>
			<TextField select label="Valid for" value={duration} onChange={(event) => durationSet(event.target.value)}>
				{link ? <MenuItem value="keep">As it is: {untilText(link)}</MenuItem> : null}
				{DURATION_OFFER_LIST.map((offer) => <MenuItem key={offer.value} value={offer.value}>{offer.label}{link ? ', from now' : ''}</MenuItem>)}
			</TextField>
			<TextField label="A note of your own (for whom, what for)" value={note} onChange={(event) => noteSet(event.target.value.slice(0, 200))} helperText="Whoever opens the link never sees it." />
		</FormDialog>
	);
});

const LinkRow = observer(function LinkRow({ store, link, isAll, onEdit }) {
	const state = store.linkStateOf(link);
	const url = store.linkUrlOf(link);
	const drive = store.driveGet(link.target?.driveId);
	const where = `${drive?.name ?? 'a drive that is no longer there'}${link.target?.path ? ` / ${link.target.path}` : ''}`;
	const copy = async () => {
		const isCopied = await textCopy(url);
		store.noticeSet(isCopied ? 'success' : 'error', isCopied ? 'The address of the link was copied.' : 'The address was not copied: press and hold the line to copy it.');
	};
	return (
		<div className="fr-link">
			<div className="fr-link-line">
				<span className="fr-link-what" title={where}>{isAll ? where : linkGivesText(link)}</span>
				<StatusChip status={state} label={STATE_LABEL[state]} color={STATE_COLOR[state]} />
			</div>
			<div className="fr-link-sub">{isAll ? `${linkGivesText(link)} · ` : ''}{untilText(link)}{link.note ? ` · ${link.note}` : ''}</div>
			{state === 'active' ? <div className="fr-link-url" title={url}>{url || 'This page has no address for a link: its host names none.'}</div> : null}
			<div className="fr-link-line">
				{state === 'active' && url ? <Button size="small" startIcon={<Copy size={13} />} onClick={copy} sx={{ height: 26 }}>Copy the address</Button> : null}
				<span className="fr-space" />
				{state !== 'revoked' ? <Tooltip title="Change what it opens, until when, its note" disableInteractive><IconButton size="small" aria-label="Change the link" onClick={() => onEdit(link)}><Pencil size={14} /></IconButton></Tooltip> : null}
				{state !== 'revoked' ? <Tooltip title="Revoke: the address opens nothing any more, for good" disableInteractive><IconButton size="small" aria-label="Revoke the link" onClick={() => store.dialogOpen({ kind: 'linkRevoke', link })}><Ban size={14} /></IconButton></Tooltip> : null}
				<Tooltip title="Forget the link" disableInteractive><IconButton size="small" aria-label="Forget the link" onClick={() => store.dialogOpen({ kind: 'linkRemove', link })}><Trash2 size={14} /></IconButton></Tooltip>
			</div>
		</div>
	);
});

export const LinkPanel = observer(function LinkPanel({ store }) {
	const panel = store.linkPanel;
	const [form, formSet] = useState(null);   // null | { link: Link | null }
	if (!panel) return null;
	const title = panel.isAll ? 'Shared links' : `Links to ${panel.name}`;
	return (
		<>
			<DetailDialog title={title} width="sm" onClose={store.linkPanelClose}
				headerActions={panel.isAll ? null : <Button size="small" variant="contained" startIcon={<Plus size={15} />} onClick={() => formSet({ link: null })}>New link</Button>}>
				{panel.status === 'loading' ? <Says><CircularProgress size={18} /></Says> : null}
				{panel.status === 'error' ? <Says title="The links were not read" says={panel.refusal.text} isError><Button size="small" onClick={store.linkPanelLoad}>Try again</Button></Says> : null}
				{panel.status === 'ready' && panel.linkList.length === 0 ? (
					<Says title={panel.isAll ? 'No folder is shared by a link' : 'No link to this folder yet'}
						says={panel.isAll ? 'Choose a folder and Share link to make one: anyone holding its address reads the folder, without an account.' : 'A link is an address anyone opens without an account, to read this folder for as long as you say.'} />
				) : null}
				{panel.status === 'ready' && panel.linkList.length > 0 ? (
					<div style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
						{panel.linkList.map((link) => <LinkRow key={link.linkId} store={store} link={link} isAll={panel.isAll} onEdit={(one) => formSet({ link: one })} />)}
					</div>
				) : null}
			</DetailDialog>
			{form ? <LinkForm store={store} link={form.link} onClose={() => formSet(null)} /> : null}
		</>
	);
});
