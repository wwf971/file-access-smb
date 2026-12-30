import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Copy } from 'lucide-react';
import { Box, CircularProgress, FormControlLabel, IconButton, Switch, TextField, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { FormDialog } from '@wwf971/react-comp-misc/mui';
import { NumberField } from '@wwf971/react-comp-misc/mui/NumberField.jsx';
import { DriveAddDialog, DriveRemoveDialog, FolderBrowse } from '../file/FileDrive.jsx';
import { PLACE_AGENT, folderTextOf, installStepListOf, locationDraftOf, locationWhyOf } from './manage-format.js';
import { DIALOG_DRIVE_ADD, DIALOG_INSTALL, DIALOG_LINK_FOLDER, DIALOG_PLACE, DIALOG_REMOVE, DIALOG_RENAME } from './ManageStore.js';

// The dialogs of the portal Manage: one open at a time (store.dialog). (Those of a connection are the
// view's own: ../file/FileConnection.jsx. PlaceDialog is of a space of the version before alone: a network
// place kept at its agent, which a person reads as a connection.)
// What each makes or changes is
// one write of the store; a refusal is said in the status line of the portal and the dialog stays.

const busyWhy = (store) => (store.busy ? 'It is being done.' : '');

// a text to copy: a value in the page's face (a token is no code), a button copying it
function CopyField({ store, value, what, label }) {
	return (
		<Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
			<TextField value={value} label={label} fullWidth multiline maxRows={3} size="small" slotProps={{ htmlInput: { readOnly: true, 'aria-label': label, style: { fontVariantNumeric: 'tabular-nums', wordBreak: 'break-all' } } }} />
			<Tooltip title={`Copy ${what}`}><span><IconButton aria-label={`Copy ${what}`} disabled={!value} onClick={() => store.copy(value, what)}><Copy size={16} /></IconButton></span></Tooltip>
		</Box>
	);
}

// a command to run: code, so drawn as code
function CodeLine({ store, code, what }) {
	return (
		<Box className="frm-code-line">
			<code>{code}</code>
			<Tooltip title={`Copy ${what}`}><IconButton size="small" aria-label={`Copy ${what}`} onClick={() => store.copy(code, what)}><Copy size={14} /></IconButton></Tooltip>
		</Box>
	);
}

const InstallDialog = observer(function InstallDialog({ store, dialog }) {
	const agent = store.agentGet(dialog.agentId);
	const token = dialog.joinToken;
	return (
		<FormDialog title={dialog.isNew ? `${agent?.name ?? 'The agent'} was made: install it` : `Install ${agent?.name ?? 'the agent'}`} width="md" onClose={store.dialogClose}
			lead="An agent runs on a machine at home that reaches your disk (a Raspberry Pi, a computer that stays on). It is told who it is by its join token: it reaches the service with it, and only your space. Keep the token as you would a password.">
			{!token ? (dialog.message ? <Typography color="error" variant="body2">{dialog.message}</Typography> : <CircularProgress size={18} />) : (
				<>
					<CopyField store={store} value={token} what="the join token" label="Join token" />
					{installStepListOf(token, agent?.name).map((step) => (
						<Box key={step.title}>
							<Typography variant="subtitle2">{step.title}</Typography>
							<Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>{step.says}</Typography>
							<CodeLine store={store} code={step.code} what="the command" />
						</Box>
					))}
					<Typography variant="body2" color="text.secondary">Once it connects, it shows as online here. To remove it from its machine with everything it keeps, even when it is broken: <code>agent_send.py {'<machine>'} clean</code>.</Typography>
				</>
			)}
		</FormDialog>
	);
});

const RenameDialog = observer(function RenameDialog({ store, dialog }) {
	const [name, nameSet] = useState(dialog.name ?? '');
	const text = name.trim();
	const why = !text ? 'Give it a name.' : text === dialog.name ? 'The name is as it was.' : busyWhy(store);
	return (
		<FormDialog title={dialog.placeKind === PLACE_AGENT ? 'Rename the agent' : 'Rename the file access point'} actionLabel="Rename" isDisabled={Boolean(why)} actionWhy={why}
			onAction={() => void store.rename(dialog.placeKind, dialog.id, text)} onClose={store.dialogClose}>
			<TextField autoFocus label="Name" value={name} onChange={(event) => nameSet(event.target.value)}
				onKeyDown={(event) => { if (event.key === 'Enter' && !why) void store.rename(dialog.placeKind, dialog.id, text); }} />
		</FormDialog>
	);
});

const PlaceDialog = observer(function PlaceDialog({ store, dialog }) {
	const before = dialog.location;
	const isNew = !before;
	const [location, locationSet] = useState(() => locationDraftOf(before));
	const nameList = store.locationListOf(dialog.agentId).map((one) => one.name);
	// a place whose password the agent keeps is changed without typing it again; one the agent says
	// nothing of (an agent that does not tell) is trusted to keep it
	const hasPassword = !isNew && before.hasPassword !== false;
	const why = locationWhyOf(location, { isNew, nameList, hasPassword }) || busyWhy(store);
	const field = (key, label, extra = {}) => (
		<TextField label={label} value={location[key]} onChange={(event) => locationSet({ ...location, [key]: event.target.value })} {...extra} />
	);
	const save = async () => {
		const result = await store.placeSave(dialog.agentId, location, isNew);
		if (result.code === 0) store.dialogClose();
	};
	return (
		<FormDialog title={isNew ? 'Add a connection' : `The connection ${before.name}`} actionLabel={isNew ? 'Add' : 'Save'} isDisabled={Boolean(why)} actionWhy={why} onAction={() => void save()} onClose={store.dialogClose}
			lead="Another machine that shares folders (a NAS), and the account the agent reaches it as. Each shared folder of it may be a file access point. The password is handed to the agent and kept there alone.">
			{field('name', 'Name', { autoFocus: isNew, disabled: !isNew, helperText: isNew ? 'How it is called (nas, office)' : 'It keeps its name until the service is updated' })}
			<Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px', gap: 1.5, alignItems: 'start' }}>
				{field('host', 'Address of the machine', { placeholder: '192.168.1.10' })}
				<NumberField label="Port" value={location.port} onChange={(value) => locationSet({ ...location, port: Number(value) })} min={1} max={65535} step={1} ariaLabel="The smb port of the machine" />
			</Box>
			<Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
				{field('user', 'Account')}
				{field('password', 'Password', { type: 'password', autoComplete: 'new-password', helperText: hasPassword ? 'Kept at the agent. Left empty: it keeps the one it has' : '' })}
			</Box>
			{field('domain', 'Domain', { helperText: 'Only where the account is of a domain (a Windows network); else left empty' })}
			<Box>
				<FormControlLabel control={<Switch checked={location.isDirectOffered} onChange={(event) => locationSet({ ...location, isDirectOffered: event.target.checked })} />} label="Direct mode offered" />
				<Typography variant="caption" color="text.secondary" component="div">A phone at home may ask this disk itself; the agent hands it the account, sealed for that phone alone. Off: the account never leaves the agent, and its file access points are always asked through the service.</Typography>
			</Box>
		</FormDialog>
	);
});

const RemoveDialog = observer(function RemoveDialog({ store, dialog }) {
	// a drive: the question the portal Files asks too
	if (dialog.placeKind !== PLACE_AGENT) {
		return <DriveRemoveDialog name={dialog.name} linkCount={store.linkStatus === 'ready' ? store.linkListOfDrive(dialog.id).length : null} isPending={Boolean(store.busy)} onRemove={() => void store.remove(dialog.placeKind, dialog.id)} onClose={store.dialogClose} />;
	}
	// the connections of an agent go with it (none of them holds an access point then: an agent that reaches one is not removed)
	const connectionNameList = store.connection.connectionList.filter((one) => one.agentId === dialog.id).map((one) => one.name);
	const connectionCount = connectionNameList.length;
	return (
		<FormDialog title={`Remove ${dialog.name}?`} actionLabel="Remove" actionColor="error" isDisabled={Boolean(store.busy)} actionWhy={busyWhy(store)} onAction={() => void store.remove(dialog.placeKind, dialog.id)} onClose={store.dialogClose}
			lead={`The agent is forgotten here, with its queue${connectionCount ? ` and its ${connectionCount === 1 ? 'connection' : `${connectionCount} connections`} (${connectionNameList.join(', ')}: no file access point lies on ${connectionCount === 1 ? 'it' : 'them'})` : ''}: it cannot reach the service any more. Whatever runs on its machine stays there until it is cleaned (agent_send.py … clean).`}>
			{null}
		</FormDialog>
	);
});

// ------------------------------------------------- the folder of a drive a link is issued for

const LinkFolderDialog = observer(function LinkFolderDialog({ store, dialog }) {
	const drive = store.driveGet(dialog.driveId);
	const why = dialog.browse.state === 'loading' ? 'The folder is being read.' : dialog.browse.state === 'error' ? 'The folder was not read.' : '';
	return (
		<FormDialog title={`A public link of which folder of ${drive?.name ?? 'the access point'}?`} actionLabel="This folder" isDisabled={Boolean(why)} actionWhy={why} onAction={store.linkFolderChoose} onClose={store.dialogClose}
			lead="Walk to the folder whoever holds the link will read. What the link gives (the folder alone, or the folders below it too) and how long it is valid are asked next.">
			<FolderBrowse rootLabel={drive?.name ?? 'Access point'} partList={dialog.partList} browse={dialog.browse} onGo={(partList) => void store.linkFolderBrowse(partList)} />
			<Typography variant="body2" color="text.secondary">The link will open <b>{folderTextOf(dialog.partList.join('/'))}</b>.</Typography>
		</FormDialog>
	);
});

export const ManageDialog = observer(function ManageDialog({ store }) {
	const dialog = store.dialog;
	if (!dialog) return null;
	// a dialog is made anew for another thing, so what was typed for one is not shown for the next
	const key = `${dialog.kind}:${dialog.agentId ?? ''}:${dialog.id ?? ''}:${dialog.driveId ?? ''}:${dialog.location?.name ?? ''}`;
	if (dialog.kind === DIALOG_INSTALL) return <InstallDialog key={key} store={store} dialog={dialog} />;
	if (dialog.kind === DIALOG_RENAME) return <RenameDialog key={key} store={store} dialog={dialog} />;
	if (dialog.kind === DIALOG_PLACE) return <PlaceDialog key={key} store={store} dialog={dialog} />;
	if (dialog.kind === DIALOG_REMOVE) return <RemoveDialog key={key} store={store} dialog={dialog} />;
	if (dialog.kind === DIALOG_DRIVE_ADD) return <DriveAddDialog add={store.driveAddFlow} />;
	if (dialog.kind === DIALOG_LINK_FOLDER) return <LinkFolderDialog key={key} store={store} dialog={dialog} />;
	return null;
});
