import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { ArrowLeft, CircleAlert, CircleCheck, Folder, FolderOpen, FolderPlus, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ExportIcon, FormDialog, ImportIcon, StatusChip } from '@wwf971/react-comp-misc/mui';
import { ChoiceCards } from '@wwf971/react-comp-misc/mui/StepDialog.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import { WhyMark } from '@wwf971/react-comp-misc/mui/WhyMark.jsx';
import {
	TREE_CONNECTION, TREE_FOLDER, TREE_MACHINE, accessWhereOf, capabilityOfKind, connectionAccountOf, connectionAddressOf, connectionHasSecret, connectionKindLabelOf, connectionKindOf, connectionSaysOf,
	folderNameOf, folderParentOf, machineNameOf, treeIdOf, treeIdRead,
} from './file-connection.js';
import { CONNECTION_FILE_EXTENSION } from './file-connection-file.js';
import { agentSaysOf, agentStateRead, driveIsOff } from './file-drive.js';
import { ACCESS_LOCAL, ACCESS_SMB } from './file-format.js';
import { timeOf, useWide } from './file-ui.jsx';
import {
	CONFLICT_CHANGE, CONFLICT_COPY, DIALOG_ADD, DIALOG_EXPORT, DIALOG_FOLDER_REMOVE, DIALOG_IMPORT, DIALOG_MOVE, DIALOG_REMOVE, DIALOG_SECRET, IMPORT_DONE, IMPORT_MAKING, IMPORT_PICK, IMPORT_SECRET, STATE_DIFFERS,
	STATE_NEW, STATE_SAME,
} from './ConnectionStore.js';
import { ConnectionAddDialog, ConnectionFields, DirectSwitch, KindIcon, PasswordField } from './FileConnectionAdd.jsx';
import './FileConnection.css';

// The connections of an account, drawn (../../doc/files.md#connections): ONE view for the portal Files
// (over its desk, from the row Connections of its side: the app has no Manage) and the portal Manage (a
// place of it). model: a ConnectionStore (ConnectionStore.js), held by the store of the portal.
//
//   wide                                                    narrow (a phone)
//   ┌ ← Connections   + New connection… + Folder ⇪ ⇩ ┐      ┌ ← Connections            ┐   ┌ ← nas   (Ready)        ┐
//   ├ the tree ──────┬ the one shown ─────────────────┤      │ + Connection… + Folder   │   │ SMB · raspi 5 · //…   │
//   │ ▾ office       │ nas  (Ready)   Check Export Rm │      │ Export…  Import…         │   │ Check now Export… Rm… │
//   │    Scanner     │ how it is reached (a draft)    │      │ ▾ office                 │ → │ how it is reached     │
//   │ nas            │ its password                   │      │    Scanner   raspi 5 (…) │   │ its password          │
//   │ Folders of …   │ its file access points         │      │ nas          raspi 5 (…) │   │ its file access points│
//   └────────────────┴────────────────────────────────┘      └──────────────────────────┘   └───────────────────────┘
//
// The tree is the kit's compact file tree: folders (virtual, of the account), the connections in them, an
// item per agent for the folders of its machine; a name typed in its place, a thing dragged into a folder
// (Move to… of its menu on a phone), the menu of a thing on its ⋯ and the right button, what can be made on
// the empty space. Every question is a dialog of its own, worded by the case.

const toneColor = { success: 'success', warning: 'warning', error: 'error', info: 'info', default: 'default' };
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function StateChip({ says }) {
	return <Tooltip title={says.says} disableInteractive><span><StatusChip status={says.label} label={says.label} color={toneColor[says.tone] ?? 'default'} /></span></Tooltip>;
}

// a button of the head: its words where there is room, greyed with why where it cannot be used
function ToolButton({ icon, label, why = '', onClick, attr }) {
	return (
		<Tooltip title={why} disableInteractive>
			<span>
				<Button size="small" variant="text" startIcon={icon} aria-disabled={why ? 'true' : undefined} onClick={onClick} {...{ [attr]: '' }}
					sx={{ height: 28, px: 0.625, minWidth: 0, fontSize: 12.5, whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.375, ml: 0 }, ...(why ? { color: 'text.disabled' } : {}) }}>{label}</Button>
			</span>
		</Tooltip>
	);
}

// ------------------------------------------------------------------------ the tree

const ConnectionTree = observer(function ConnectionTree({ model }) {
	const changeWhy = model.changeWhy;
	const menuOf = (item) => {
		if (item.kind === TREE_FOLDER) {
			return [
				{ label: 'New connection here…', isDisabled: Boolean(model.addWhy), onClick: () => model.addOpen({ folder: item.path }) },
				{ label: 'New folder here', isDisabled: Boolean(changeWhy), onClick: () => void model.folderAdd(item.path) },
				{ label: 'Move to…', isDisabled: Boolean(changeWhy), onClick: () => model.moveAsk(item.id) },
				{ label: 'Export…', onClick: () => model.exportOpen([item.id]) },
				'divider',
				{ label: 'Remove…', color: 'error', isDisabled: Boolean(changeWhy), onClick: () => model.folderRemoveAsk(item.path) },
			];
		}
		if (item.kind === TREE_MACHINE) {
			return [
				{ label: 'Add a file access point…', isDisabled: !item.thing.isOnline, onClick: () => model.given.drive.addOpen?.({ agentId: item.thing.agentId, isLocal: true }) },
				{ label: 'Export…', onClick: () => model.exportOpen([item.id]) },
			];
		}
		const connection = item.thing;
		const agent = model.agentGet(connection.agentId);
		const isLegacy = Boolean(connection.isLegacy);
		return [
			{ label: 'Check now', isDisabled: isLegacy || !agent?.isOnline, onClick: () => { model.select(item.id); void model.check(connection.connectionId); } },
			{ label: 'Add a file access point…', isDisabled: !agent?.isOnline, onClick: () => model.given.drive.addOpen?.({ connectionId: connection.connectionId }) },
			...(connectionKindOf(connection.kind)?.hasSecret ? [{ label: 'Set password…', isDisabled: isLegacy || !agent?.isOnline, onClick: () => model.secretOpen(connection.connectionId) }] : []),
			{ label: 'Move to…', isDisabled: Boolean(changeWhy) || isLegacy, onClick: () => model.moveAsk(item.id) },
			{ label: 'Export…', isDisabled: isLegacy, onClick: () => model.exportOpen([item.id]) },
			'divider',
			{ label: 'Remove…', color: 'error', isDisabled: Boolean(changeWhy) || isLegacy, onClick: () => model.removeAsk(connection.connectionId) },
		];
	};
	const actionOf = (item) => {
		if (item.kind !== TREE_CONNECTION) return null;
		if (model.isPending(model.keyOf(item.thing.connectionId))) return <CircularProgress size={13} />;
		// its state in a word; a press on it opens the row as a press on its name does
		return <span onClick={() => model.treeOpen(item)} style={{ display: 'inline-flex', cursor: 'pointer' }}><StateChip says={connectionSaysOf(item.thing, { isAgentOnline: model.agentGet(item.thing.agentId)?.isOnline === true })} /></span>;
	};
	return (
		<TreeView
			label="Your connections, in their folders"
			itemList={model.treeItemList}
			selectedId={model.selectedId || null}
			onOpen={model.treeOpen}
			foldedIdList={model.foldedIdList}
			onFoldedChange={model.foldedSet}
			empty={model.isRead ? 'No connection yet.' : 'Being read…'}
			iconOf={(item, { isOpen }) => (item.kind === TREE_FOLDER ? (isOpen ? <FolderOpen size={15} /> : <Folder size={15} />) : <KindIcon kind={item.kind === TREE_MACHINE ? ACCESS_LOCAL : item.thing.kind} size={15} />)}
			noteOf={(item) => (item.kind === TREE_CONNECTION ? model.agentGet(item.thing.agentId)?.name ?? '' : '')}
			titleOf={(item) => (item.kind === TREE_CONNECTION ? `${connectionKindLabelOf(item.thing.kind)} · ${connectionAddressOf(item.thing)} · reached by ${model.agentGet(item.thing.agentId)?.name ?? 'an agent no longer here'}` : undefined)}
			actionOf={actionOf}
			isDimmedOf={(item) => (item.kind === TREE_CONNECTION ? model.agentGet(item.thing.agentId)?.isOnline !== true : item.kind === TREE_MACHINE ? !item.thing.isOnline : false)}
			menuOf={menuOf}
			spaceMenuOf={() => [
				{ label: 'New connection…', isDisabled: Boolean(model.addWhy), onClick: () => model.addOpen() },
				{ label: 'New folder', isDisabled: Boolean(changeWhy), onClick: () => void model.folderAdd('') },
				{ label: 'Import…', isDisabled: Boolean(changeWhy), onClick: () => void model.importPick() },
			]}
			onRename={(item, name) => void model.rename(item, name)}
			canRename={(item) => model.canChange(item)}
			renameAskId={model.renameAskId}
			onRenameEnd={model.renameAskEnd}
			onMove={(item, where) => void model.move(item, where)}
			canDrag={(item) => model.canChange(item)}
			// things lie in folders by name: one is let go on a folder, or on the top, never between two
			canDrop={(item, { parentId, target, position }) => (position === 'inside' ? !target || target.kind === TREE_FOLDER : (parentId === null || parentId === undefined) && (item.parentId ?? null) !== null)}
			sx={{ flex: '1 0 auto' }}
		/>
	);
});

// --------------------------------------------------- the file access points of a thing

const AccessPointList = observer(function AccessPointList({ model, driveList, addWhy, onAdd }) {
	const drive = model.given.drive;
	return (
		<section className="frc-section" data-points="">
			<div className="frc-section-head">
				<span className="frc-section-title">File access points</span><span className="frc-count">{driveList.length || ''}</span><span className="frc-space" />
				{addWhy ? <WhyMark why={addWhy} label="Why no file access point is added now" /> : null}
				<Button size="small" variant="outlined" startIcon={<Plus size={14} />} aria-disabled={addWhy ? 'true' : undefined} onClick={() => { if (addWhy) model.noticeSet('info', addWhy); else onAdd(); }}
					sx={{ height: 28, ...(addWhy ? { color: 'text.disabled', borderColor: 'divider' } : {}) }} data-point-add="">Add a file access point…</Button>
			</div>
			{driveList.length === 0 ? <div className="frc-empty">None yet. A file access point is a folder reached through it, opened as a tile on Home.</div> : (
				<div className="frc-point-list">
					{driveList.map((one) => {
						const isOff = driveIsOff(one);
						const isPending = drive.isPending?.(one.driveId) === true;
						return (
							<div key={one.driveId} className="frc-point" data-point={one.driveId} data-off={isOff ? '' : undefined}>
								<div className="frc-point-text">
									<span className="frc-point-name">{one.name}</span>
									<span className="frc-point-sub" title={accessWhereOf(one.access)}>{accessWhereOf(one.access)}{one.state?.state === 'unreached' && !isOff ? ' · not reached' : ''}</span>
								</div>
								<div className="frc-point-tools">
									{isPending ? <CircularProgress size={14} /> : null}
									<ToggleButtonGroup size="small" exclusive disabled={isPending} value={isOff ? 'off' : 'on'} onChange={(event, next) => { if (next) void drive.disabledSet?.(one.driveId, next === 'off'); }} aria-label={`Whether ${one.name} is in use`}>
										<ToggleButton value="on" sx={{ px: 1, py: 0.25 }} title="Read, on every device; its public links open">In use</ToggleButton>
										<ToggleButton value="off" sx={{ px: 1, py: 0.25 }} title="Kept and listed, read by nothing, on any device; its public links open nothing">Off</ToggleButton>
									</ToggleButtonGroup>
									<ToggleButtonGroup size="small" exclusive disabled={isPending} value={one.setting?.isEditable ? 'edit' : 'read'} onChange={(event, next) => { if (next) void drive.editableSet?.(one.driveId, next === 'edit'); }} aria-label={`Whether ${one.name} is changed`}>
										<ToggleButton value="read" sx={{ px: 1, py: 0.25 }} title="Nothing of it is changed">Read only</ToggleButton>
										<ToggleButton value="edit" sx={{ px: 1, py: 0.25 }} title="Files may be made, uploaded, renamed, moved and deleted">Editable</ToggleButton>
									</ToggleButtonGroup>
									{drive.open ? (
										<Tooltip title={isOff ? 'It is turned off: turn it on to open it' : 'Open it in Files'} disableInteractive>
											<span><Button size="small" variant="text" disabled={isOff} onClick={() => drive.open(one.driveId)} sx={{ height: 28, minWidth: 0, px: 1 }}>Open</Button></span>
										</Tooltip>
									) : null}
									<Tooltip title="Remove this file access point…" disableInteractive>
										<span><IconButton size="small" aria-label={`Remove the file access point ${one.name}`} disabled={isPending} onClick={() => void drive.removeAsk?.(one.driveId)}><Trash2 size={15} /></IconButton></span>
									</Tooltip>
								</div>
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
});

// ------------------------------------------------------------- the page of a connection

// what the last check said, in a line
function CheckLine({ check }) {
	if (!check || check.state === 'loading' || !check.timeMs) return null;
	return (
		<div className="frc-check" data-tone={check.isReached ? 'success' : 'error'} role={check.isReached ? 'status' : 'alert'} data-check="">
			{check.isReached ? <CircleCheck size={15} aria-hidden="true" /> : <CircleAlert size={15} aria-hidden="true" />}
			<span>Checked {timeOf(check.timeMs)}: {check.text}</span>
		</div>
	);
}

const ConnectionPage = observer(function ConnectionPage({ model, connection, agent, driveList }) {
	const draft = model.draft?.connectionId === connection.connectionId ? model.draft.value : null;
	const isLegacy = Boolean(connection.isLegacy);
	const about = connectionKindOf(connection.kind);
	const says = connectionSaysOf(connection, { isAgentOnline: agent?.isOnline === true });
	const check = model.checkById[connection.connectionId];
	const isPending = model.isPending(model.keyOf(connection.connectionId));
	const awayWhy = !agent ? 'Its agent is no longer in your account.' : agent.isOnline ? '' : `${agent.name} is away: it is asked when it is back.`;
	const changeWhy = model.changeWhy;
	const hasSecret = connectionHasSecret(connection);
	const isDirty = model.isDraftDirty;
	const saveWhy = !isDirty ? 'Nothing was changed.' : model.draftWhy || (isPending ? 'It is being done.' : '');
	const capability = capabilityOfKind(agent?.state, connection.kind);
	const addWhy = awayWhy || (capability.isSupported ? '' : capability.why);
	return (
		<div className="frc-page" data-page={connection.connectionId}>
			<div className="frc-page-head">
				<span className="frc-page-mark"><KindIcon kind={connection.kind} size={20} /></span>
				<h2 className="frc-page-title">{connection.name}</h2>
				<StateChip says={says} />
				<span className="frc-space" />
			</div>
			<div className="frc-page-sub">{about?.label ?? connection.kind} · {connectionAddressOf(connection)} · {connectionAccountOf(connection)} · reached by {agent?.name ?? 'an agent no longer here'}{agent && !agent.isOnline ? ' (away)' : ''}</div>
			<div className="frc-page-tools">
				<Tooltip title={isLegacy ? changeWhy : awayWhy} disableInteractive>
					<span><Button size="small" variant="outlined" disabled={Boolean(isLegacy || awayWhy) || check?.state === 'loading'} startIcon={check?.state === 'loading' ? <CircularProgress size={13} color="inherit" /> : <RefreshCw size={14} />} onClick={() => void model.check(connection.connectionId)} data-check-now="">Check now</Button></span>
				</Tooltip>
				<Tooltip title={isLegacy ? changeWhy : ''} disableInteractive>
					<span><Button size="small" variant="outlined" disabled={isLegacy} startIcon={<ExportIcon sx={{ fontSize: 16 }} />} onClick={() => model.exportOpen([treeIdOf(TREE_CONNECTION, connection.connectionId)])} data-export-one="">Export…</Button></span>
				</Tooltip>
				<Tooltip title={changeWhy} disableInteractive>
					<span><Button size="small" variant="outlined" color="error" disabled={Boolean(changeWhy) || isLegacy} startIcon={<Trash2 size={14} />} onClick={() => model.removeAsk(connection.connectionId)} data-remove="">Remove…</Button></span>
				</Tooltip>
			</div>
			<CheckLine check={check} />
			{changeWhy ? <div className="frc-note" role="status">{changeWhy}</div> : null}

			<section className="frc-section" data-fields="">
				<div className="frc-section-head"><span className="frc-section-title">How it is reached</span></div>
				{draft ? (
					<div className="frc-form">
						<TextField label="Name" value={draft.name} disabled={Boolean(changeWhy)} onChange={(event) => model.draftSet({ name: event.target.value })} />
						<ConnectionFields draft={draft} onChange={model.draftSet} isDisabled={Boolean(changeWhy)} />
						<div className="frc-draft-bar">
							<span className="frc-draft-says" data-dirty={isDirty ? '' : undefined}>{isDirty ? (model.draftWhy || 'Not saved') : 'No changes'}</span>
							<Button size="small" variant="text" disabled={!isDirty} onClick={model.draftCancel}>Cancel</Button>
							<Tooltip title={saveWhy} disableInteractive>
								<span><Button size="small" variant="contained" disabled={Boolean(saveWhy)} startIcon={isPending && isDirty ? <CircularProgress size={13} color="inherit" /> : undefined} onClick={() => void model.draftSave()} data-save="">Save</Button></span>
							</Tooltip>
						</div>
					</div>
				) : null}
				<div className="frc-kv">
					{about?.hasSecret ? (
						<div className="frc-kv-row" data-secret={hasSecret === false ? 'none' : hasSecret ? 'set' : 'unknown'}>
							<span className="frc-kv-key">Password</span>
							<span className="frc-kv-value">{hasSecret === false ? 'Not set: nothing of it is read until it is' : hasSecret ? 'Set, kept at the agent alone' : 'Kept at the agent alone, never shown'}</span>
							<Tooltip title={isLegacy ? changeWhy : awayWhy} disableInteractive>
								<span><Button size="small" variant={hasSecret === false ? 'contained' : 'outlined'} disabled={Boolean(isLegacy || awayWhy)} startIcon={<KeyRound size={14} />} onClick={() => model.secretOpen(connection.connectionId)} data-secret-set="">Set password…</Button></span>
							</Tooltip>
						</div>
					) : null}
					{connection.kind === ACCESS_SMB ? (
						<div className="frc-kv-row">
							<span className="frc-kv-key">Direct mode</span>
							<span className="frc-kv-value">{connection.isDirectOffered !== false ? 'A phone at home may ask this disk itself' : 'Its account never leaves the agent'}</span>
							{isPending && !isDirty ? <CircularProgress size={14} /> : null}
							<DirectSwitch value={connection.isDirectOffered !== false} isDisabled={Boolean(changeWhy) || isLegacy || isPending} onChange={(isDirectOffered) => void model.directSet(connection.connectionId, isDirectOffered)} />
						</div>
					) : null}
				</div>
			</section>

			<AccessPointList model={model} driveList={driveList} addWhy={addWhy} onAdd={() => model.given.drive.addOpen?.({ connectionId: connection.connectionId })} />
		</div>
	);
});

// the folders of the machine of an agent: they need no connection
const MachinePage = observer(function MachinePage({ model, agent, driveList }) {
	const read = agentStateRead(agent.state);
	const local = read.capabilityLocal;
	const addWhy = !agent.isOnline ? `${agent.name} is away: it cannot look into its folders now.` : local.isSupported ? '' : local.why || 'This agent was installed without its machine: it reaches connections only.';
	return (
		<div className="frc-page" data-page={`machine:${agent.agentId}`}>
			<div className="frc-page-head">
				<span className="frc-page-mark"><KindIcon kind={ACCESS_LOCAL} size={20} /></span>
				<h2 className="frc-page-title">{machineNameOf(agent)}</h2>
				<StatusChip status={agentSaysOf(agent).label} label={agentSaysOf(agent).label} color={toneColor[agentSaysOf(agent).tone] ?? 'default'} />
			</div>
			<div className="frc-page-sub">
				{read.hostName ? `${read.hostName} · ` : ''}{local.isSupported ? (local.isWritable ? 'its folders are read and written' : 'its folders are read, not written') : 'its folders are not reached'}. A folder of the machine the agent runs on needs no connection.
			</div>
			<div className="frc-page-tools">
				<Button size="small" variant="outlined" startIcon={<ExportIcon sx={{ fontSize: 16 }} />} onClick={() => model.exportOpen([treeIdOf(TREE_MACHINE, agent.agentId)])} data-export-one="">Export…</Button>
			</div>
			<AccessPointList model={model} driveList={driveList} addWhy={addWhy} onAdd={() => model.given.drive.addOpen?.({ agentId: agent.agentId, isLocal: true })} />
		</div>
	);
});

// ---------------------------------------------------------------------- the dialogs

const SecretDialog = observer(function SecretDialog({ model, dialog }) {
	const connection = model.connectionGet(dialog.connectionId);
	const [password, passwordSet] = useState('');
	const [said, saidSet] = useState('');
	const isPending = connection ? model.isPending(model.keyOf(connection.connectionId)) || model.checkById[connection.connectionId]?.state === 'loading' : false;
	if (!connection) return null;
	const agent = model.agentGet(connection.agentId);
	const why = !password ? 'Type the password.' : isPending ? 'It is being done.' : '';
	const run = async () => {
		if (why) return;
		const typed = password;
		passwordSet('');
		saidSet('');
		const says = await model.secretSet(connection.connectionId, typed);
		if (says.isReached) { model.dialogClose(); model.noticeSet('success', `The password of ${connection.name} is set, and its agent reached it.`); } else saidSet(says.text);
	};
	return (
		<FormDialog title={`The password of ${connection.name}`} width="xs" actionLabel="Set the password" actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <KeyRound size={15} />}
			isDisabled={Boolean(why)} actionWhy={why} onAction={() => void run()} onClose={model.dialogClose}
			lead={`${connectionAccountOf(connection)} at ${connectionAddressOf(connection)}. It is handed to ${agent?.name ?? 'the agent'} and kept there alone: no page, no file and no log holds it. ${agent?.name ?? 'The agent'} connects with it at once.`}>
			<PasswordField autoFocus value={password} onChange={(value) => { passwordSet(value); saidSet(''); }} onEnter={() => void run()} error={Boolean(said)}
				helperText={said || (connection.state?.state === 'secretNeeded' ? 'Its agent keeps none for it: nothing of it is read until one is set' : 'The one its agent keeps is replaced')} />
		</FormDialog>
	);
});

const RemoveDialog = observer(function RemoveDialog({ model, dialog }) {
	const connection = model.connectionGet(dialog.connectionId);
	if (!connection) return null;
	const driveList = model.driveListOf(connection);
	const isPending = model.isPending(model.keyOf(connection.connectionId));
	const count = driveList.length;
	const why = isPending ? 'It is being done.' : count > 0 && !dialog.isDeep ? `Tick that ${count === 1 ? 'its file access point goes' : 'its file access points go'} with it: ${count === 1 ? 'it' : 'they'} would lead nowhere without it.` : '';
	return (
		<FormDialog title={`Remove ${connection.name}?`} width="xs" actionLabel={count > 0 && dialog.isDeep ? `Remove it and ${plural(count, 'access point')}` : 'Remove'} actionColor="error"
			actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <Trash2 size={15} />} isDisabled={Boolean(why)} actionWhy={why}
			onAction={() => void model.remove(connection.connectionId, { isDeep: dialog.isDeep })} onClose={model.dialogClose}
			lead={count === 0
				? 'The connection is forgotten in your account, and its password at its agent. No file access point lies on it. Nothing on the disk is touched.'
				: `${plural(count, 'file access point')} ${count === 1 ? 'is' : 'are'} reached through it: ${driveList.map((one) => one.name).join(', ')}. A connection that an access point names is not removed alone.`}>
			{count > 0 ? (
				<Box>
					<FormControlLabel control={<Checkbox size="small" checked={dialog.isDeep} onChange={(event) => model.dialogSet({ isDeep: event.target.checked, said: '' })} slotProps={{ input: { 'data-deep': '' } }} />}
						label={<Typography variant="body2">Remove {count === 1 ? 'that file access point' : `those ${count} file access points`} with it, and {count === 1 ? 'its' : 'their'} public links</Typography>} />
					<Typography variant="caption" color="text.secondary" component="div">Every device stops listing {count === 1 ? 'it' : 'them'}; bookmarks of {count === 1 ? 'its' : 'their'} folders lead nowhere. Nothing on the disk is touched: the files stay as they are.</Typography>
				</Box>
			) : null}
			{dialog.said ? <Typography variant="body2" color="error" role="alert">{dialog.said}</Typography> : null}
		</FormDialog>
	);
});

const FolderRemoveDialog = observer(function FolderRemoveDialog({ model, dialog }) {
	const isPending = model.isPending('folder') || model.isAnyPending;
	const parent = folderParentOf(dialog.path);
	return (
		<FormDialog title={`Remove the folder ${folderNameOf(dialog.path)}?`} width="xs" actionLabel="Remove the folder" actionColor="error" actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <Trash2 size={15} />}
			isDisabled={isPending} actionWhy="It is being done." onAction={() => void model.folderRemove(dialog.path)} onClose={model.dialogClose}
			lead={`The folder alone goes. What it holds (${[dialog.connectionCount ? plural(dialog.connectionCount, 'connection') : '', dialog.folderCount ? plural(dialog.folderCount, 'folder') : ''].filter(Boolean).join(', ')}) stands ${parent ? `in ${folderNameOf(parent)}` : 'at the top'} from then on: no connection is removed.`}>
			{null}
		</FormDialog>
	);
});

// a thing put into another folder by its menu (a phone drags nothing)
const MoveDialog = observer(function MoveDialog({ model, dialog }) {
	const item = model.treeItemGet(dialog.id);
	const [parent, parentSet] = useState(item ? (item.kind === TREE_FOLDER ? folderParentOf(item.path) : item.path) : '');
	if (!item) return null;
	const here = item.kind === TREE_FOLDER ? folderParentOf(item.path) : item.path;
	// a folder goes into no folder of its own
	const choiceList = model.folderAllList.filter((path) => item.kind !== TREE_FOLDER || !(path === item.path || path.startsWith(`${item.path}/`)));
	const isPending = model.isAnyPending;
	const why = parent === here ? 'It is there already.' : isPending ? 'It is being done.' : '';
	const run = async () => {
		await model.move(item, { parentId: parent ? treeIdOf(TREE_FOLDER, parent) : null });
		model.dialogClose();
	};
	return (
		<FormDialog title={`Move ${item.name}`} width="xs" actionLabel="Move" actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : undefined} isDisabled={Boolean(why)} actionWhy={why} onAction={() => void run()} onClose={model.dialogClose}>
			<TextField select label="Into" value={parent} onChange={(event) => parentSet(event.target.value)} helperText={choiceList.length === 0 ? 'There is no other folder yet: New folder makes one.' : ' '}>
				<MenuItem value="">The top of your connections</MenuItem>
				{choiceList.map((path) => <MenuItem key={path} value={path} sx={{ pl: 2 + (path.split('/').length - 1) * 2 }}>{folderNameOf(path)}</MenuItem>)}
			</TextField>
		</FormDialog>
	);
});

// what is written as files: the things ticked in the tree, and the name of the file of each
const ExportDialog = observer(function ExportDialog({ model, dialog }) {
	const fileList = model.exportFileList;
	const isPending = model.isPending('export');
	const problem = fileList.find((one) => one.problem);
	const why = fileList.length === 0 ? 'Tick at least one connection.' : problem ? `The file of ${problem.name}: ${problem.problem}` : isPending ? 'They are being written.' : '';
	return (
		<FormDialog title="Export connections" width="sm" actionLabel={fileList.length ? `Export ${fileList.length}` : 'Export'} actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <ExportIcon />}
			isDisabled={Boolean(why)} actionWhy={why} onAction={() => void model.exportRun()} onClose={model.dialogClose}
			lead="Each connection ticked is written as a file of its own, with its file access points: a backup to keep, taken in again by Import…. No password is ever written: it is typed again where a file is taken in.">
			<Box className="frc-export-tree" data-export-tree="">
				<TreeView label="What is written" itemList={model.treeItemList.filter((item) => item.kind !== TREE_CONNECTION || !item.thing.isLegacy)} selectedId={null} onOpen={(item) => model.exportTick(item, model.exportTickOf(item) !== true)}
					foldedIdList={[]} onFoldedChange={() => {}} empty="No connection yet."
					iconOf={(item, { isOpen }) => (item.kind === TREE_FOLDER ? (isOpen ? <FolderOpen size={15} /> : <Folder size={15} />) : <KindIcon kind={item.kind === TREE_MACHINE ? ACCESS_LOCAL : item.thing.kind} size={15} />)}
					textOf={(item) => (item.kind === TREE_FOLDER ? '' : plural(item.kind === TREE_MACHINE ? model.driveList.filter((one) => one.agentId === item.thing.agentId && one.access?.kind === ACCESS_LOCAL).length : model.driveListOf(item.thing).length, 'access point'))}
					tickOf={(item) => model.exportTickOf(item)} onTick={(item, isTicked) => model.exportTick(item, isTicked)} />
			</Box>
			<Box>
				<Typography variant="subtitle2" sx={{ mb: 0.5 }}>The files</Typography>
				<Box className="frc-file-list" data-export-files="">
					{fileList.length === 0 ? <Typography variant="body2" color="text.disabled" sx={{ py: 0.5 }}>Nothing is ticked yet.</Typography> : null}
					{fileList.map((one) => (
						<div key={one.id} className="frc-file-row">
							<span className="frc-file-name" title={one.name}>{one.name}</span>
							<TextField size="small" variant="standard" value={one.text} error={Boolean(one.problem)} helperText={one.problem || undefined} onChange={(event) => model.exportNameSet(one.id, event.target.value)}
								slotProps={{ htmlInput: { 'aria-label': `The file name of ${one.name}`, spellCheck: false } }} sx={{ '& .MuiInputBase-input': { fontSize: 13.5, py: '3px' } }} />
						</div>
					))}
				</Box>
				<Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
					{fileList.length > 1 ? 'Several are written as a folder of files, where this device lets a page make one; else one after another.' : `A name ends with ${CONNECTION_FILE_EXTENSION}.`}
				</Typography>
			</Box>
			{dialog.said ? <Typography variant="body2" color="error" role="alert">{dialog.said}</Typography> : null}
		</FormDialog>
	);
});

const STATE_LABEL = { [STATE_NEW]: 'New here', [STATE_SAME]: 'The same as here', [STATE_DIFFERS]: 'Here already, and different' };
const STATE_COLOR = { [STATE_NEW]: 'success', [STATE_SAME]: 'default', [STATE_DIFFERS]: 'warning' };
const CONFLICT_LIST = [
	{ value: CONFLICT_COPY, label: 'Keep both', description: 'What the file holds is made beside the one here, under its name with a number.' },
	{ value: CONFLICT_CHANGE, label: 'Change the one here', description: 'The one here gets the address and the account of the file, and the access points it lacks. None is removed.' },
];

// the password of one connection taken in, asked right there: typed, tried at once, or left out
const ImportSecret = observer(function ImportSecret({ model, dialog }) {
	const connection = model.importSecretConnection;
	const [password, passwordSet] = useState('');
	useEffect(() => { passwordSet(''); }, [connection?.connectionId]);
	if (!connection) return null;
	const isPending = model.isPending(model.keyOf(connection.connectionId)) || model.checkById[connection.connectionId]?.state === 'loading';
	const run = () => { if (!password || isPending) return; const typed = password; passwordSet(''); void model.importSecretSet(typed); };
	return (
		<Box className="frc-import-secret" data-import-secret={connection.connectionId}>
			<Typography variant="subtitle2">The password of {connection.name} <Typography component="span" variant="body2" color="text.secondary">({dialog.secretAt + 1} of {dialog.secretList.length})</Typography></Typography>
			<Typography variant="body2" color="text.secondary">{connectionAccountOf(connection)} at {connectionAddressOf(connection)}. A file never holds a password: it is typed here, handed to {model.agentGet(connection.agentId)?.name ?? 'the agent'}, and kept there alone.</Typography>
			<PasswordField autoFocus value={password} onChange={passwordSet} onEnter={run} error={Boolean(dialog.secretSaid)} helperText={dialog.secretSaid || 'Left out: the connection says Password needed until it is set'} disabled={isPending} />
			<Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
				<Button size="small" variant="text" disabled={isPending} onClick={model.importSecretSkip} data-secret-skip="">Leave it out</Button>
				<Button size="small" variant="contained" disabled={!password || isPending} startIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <KeyRound size={14} />} onClick={run} data-secret-ok="">Set the password</Button>
			</Box>
		</Box>
	);
});

// files taken in: each said against what is there, the agent that takes it; then made, then their passwords
const ImportDialog = observer(function ImportDialog({ model, dialog }) {
	const isPick = dialog.phase === IMPORT_PICK;
	const tickedCount = dialog.rowList.filter((row) => row.isTicked && row.file).length;
	const saidById = Object.fromEntries(dialog.rowList.map((row) => [row.id, model.importSaidOf(row)]));
	const isConflict = isPick && dialog.rowList.some((row) => row.isTicked && saidById[row.id].state === STATE_DIFFERS && saidById[row.id].canChange);
	const agentList = model.agentList;
	const madeCount = dialog.rowList.filter((row) => row.result && row.result.state !== 'failed' && row.result.state !== 'making').length;
	const title = isPick ? 'Import connections' : dialog.phase === IMPORT_MAKING ? 'Importing…' : dialog.phase === IMPORT_SECRET ? 'Their passwords' : 'Imported';
	return (
		<FormDialog title={title} width="sm"
			actionLabel={isPick ? (tickedCount ? `Import ${tickedCount}` : 'Import') : undefined} actionIcon={isPick ? <ImportIcon /> : undefined} isDisabled={isPick ? Boolean(model.importWhy) : undefined} actionWhy={isPick ? model.importWhy : undefined}
			onAction={isPick ? () => void model.importRun() : undefined} onClose={model.dialogClose} isCloseDisabled={dialog.phase === IMPORT_MAKING} closeLabel={dialog.phase === IMPORT_DONE ? 'Close' : undefined}
			lead={isPick ? 'Each file is said against what your account holds, by its name and its folder. Only what is ticked is made. A file holds no password: each is asked after, one by one.'
				: dialog.phase === IMPORT_DONE ? `${plural(madeCount, 'file')} taken in.${dialog.secretList.length ? ' A connection whose password was left out says Password needed until it is set.' : ''}` : undefined}>
			<Box className="frc-import-list" data-import-list="">
				{dialog.rowList.map((row) => {
					const said = saidById[row.id];
					const file = row.file;
					const result = row.result;
					return (
						<div key={row.id} className="frc-import-row" data-import-row={row.id} data-state={said.state || 'unread'}>
							<Checkbox size="small" checked={row.isTicked} disabled={!isPick || !file || said.state === STATE_SAME} onChange={(event) => model.importRowSet(row.id, { isTicked: event.target.checked })}
								slotProps={{ input: { 'aria-label': `Take in ${file?.name ?? row.fileName}` } }} sx={{ p: 0.25, mt: '1px' }} />
							<span className="frc-import-mark">{file ? <KindIcon kind={file.connection.kind} size={16} /> : <CircleAlert size={16} />}</span>
							<div className="frc-import-text">
								<span className="frc-import-name">{file ? file.name : row.fileName}{file?.folder ? <span className="frc-import-folder"> in {file.folder}</span> : null}</span>
								<span className="frc-import-sub">
									{file ? `${connectionKindLabelOf(file.connection.kind)}${file.connection.kind === ACCESS_LOCAL ? '' : ` · ${connectionAddressOf(file.connection)}`} · ${plural(file.accessPointList.length, 'access point')} · ${row.fileName}` : row.why}
								</span>
								{file && said.says && isPick ? <span className="frc-import-sub">{said.says}</span> : null}
								{result && result.state !== 'making' ? <span className="frc-import-result" data-failed={result.state === 'failed' ? '' : undefined}>{result.text}</span> : null}
							</div>
							<div className="frc-import-end">
								{result?.state === 'making' ? <CircularProgress size={14} /> : file ? <StatusChip status={said.state} label={result && result.state !== 'failed' ? (result.state === 'changed' ? 'Changed' : 'Made') : STATE_LABEL[said.state] ?? ''} color={result && result.state !== 'failed' ? 'success' : STATE_COLOR[said.state] ?? 'default'} /> : <StatusChip status="unread" label="Not read" color="error" />}
								{file && isPick && said.state !== STATE_SAME && agentList.length > 0 ? (
									<TextField select size="small" variant="standard" value={row.agentId} onChange={(event) => model.importRowSet(row.id, { agentId: event.target.value })}
										slotProps={{ htmlInput: { 'aria-label': `The agent that takes ${file.name}` } }} sx={{ minWidth: 110, '& .MuiSelect-select': { fontSize: 13, py: '2px' } }}>
										{agentList.map((agent) => <MenuItem key={agent.agentId} value={agent.agentId}>{agent.name}{agent.name === file.agent ? '' : ''}{agent.isOnline ? '' : ' (away)'}</MenuItem>)}
									</TextField>
								) : null}
							</div>
						</div>
					);
				})}
			</Box>
			{isConflict ? (
				<Box>
					<Typography variant="subtitle2" sx={{ mb: 0.75 }}>Here already, and different: what becomes of the ones here?</Typography>
					<ChoiceCards label="A connection already here" value={dialog.conflict} onChange={model.importConflictSet} columnCount={2} optionList={CONFLICT_LIST} />
				</Box>
			) : null}
			{dialog.phase === IMPORT_SECRET ? <ImportSecret model={model} dialog={dialog} /> : null}
		</FormDialog>
	);
});

export const ConnectionDialogs = observer(function ConnectionDialogs({ model }) {
	const dialog = model.dialog;
	if (!dialog) return null;
	if (dialog.kind === DIALOG_ADD) return <ConnectionAddDialog flow={model.add} onClose={model.dialogClose} />;
	if (dialog.kind === DIALOG_SECRET) return <SecretDialog key={dialog.connectionId} model={model} dialog={dialog} />;
	if (dialog.kind === DIALOG_REMOVE) return <RemoveDialog key={dialog.connectionId} model={model} dialog={dialog} />;
	if (dialog.kind === DIALOG_FOLDER_REMOVE) return <FolderRemoveDialog model={model} dialog={dialog} />;
	if (dialog.kind === DIALOG_MOVE) return <MoveDialog key={dialog.id} model={model} dialog={dialog} />;
	if (dialog.kind === DIALOG_EXPORT) return <ExportDialog model={model} dialog={dialog} />;
	if (dialog.kind === DIALOG_IMPORT) return <ImportDialog model={model} dialog={dialog} />;
	return null;
});

// ------------------------------------------------------------------------- the view

// onClose: given where the view lies over something (the desk of the portal Files): its arrow leaves it.
// children: what whoever draws the view says over it (what was done last)
export const ConnectionView = observer(function ConnectionView({ model, onClose = null, title = 'Connections', children = null }) {
	const rootRef = useRef(null);
	const isWide = useWide(rootRef, 720);
	const selected = model.selected;
	const isPageAlone = !isWide && Boolean(selected);
	const changeWhy = model.changeWhy;
	const count = model.shownList.length;
	const back = isPageAlone ? () => model.select('') : onClose;
	return (
		<div className="frc" ref={rootRef} data-wide={isWide ? '' : undefined} data-connections="">
			<div className="frc-head">
				{back ? <Tooltip title={isPageAlone ? 'Back to your connections' : 'Back to the files'} disableInteractive><IconButton aria-label={isPageAlone ? 'Back to your connections' : 'Back to the files'} onClick={back} data-back=""><ArrowLeft size={19} /></IconButton></Tooltip> : null}
				<span className="frc-title">{title}</span>
				{isPageAlone ? null : <span className="frc-count">{count || ''}</span>}
				{changeWhy && !isPageAlone ? <WhyMark why={changeWhy} label="Why connections are not changed here" /> : null}
				<span className="frc-space" />
				{isWide ? <ConnectionTools model={model} /> : null}
			</div>
			{!isWide && !isPageAlone ? <div className="frc-tools"><ConnectionTools model={model} /></div> : null}
			<div className="frc-body">
				{isPageAlone ? null : (
					<div className="frc-tree" data-tree="">
						<ConnectionTree model={model} />
					</div>
				)}
				{isWide || isPageAlone ? (
					<div className="frc-main">
						{selected?.kind === TREE_CONNECTION ? <ConnectionPage key={selected.connection.connectionId} model={model} connection={selected.connection} agent={selected.agent} driveList={selected.driveList} /> : null}
						{selected?.kind === TREE_MACHINE ? <MachinePage key={selected.agent.agentId} model={model} agent={selected.agent} driveList={selected.driveList} /> : null}
						{!selected ? (
							<div className="frc-says">
								<span className="frc-says-title">{count ? 'Choose a connection' : 'No connection yet'}</span>
								<span>A connection is how your agent at home reaches a storage: the address of a network disk or a server, and the account it is reached as. Any number of file access points lie on one: each a folder of it, opened as a tile on Home.</span>
							</div>
						) : null}
					</div>
				) : null}
			</div>
			{children}
			<ConnectionDialogs model={model} />
		</div>
	);
});

// what is made and handed on, at the head: visible buttons, each greyed with why where it cannot be used
const ConnectionTools = observer(function ConnectionTools({ model }) {
	const selectedId = model.selectedId;
	return (
		<>
			<ToolButton icon={<Plus size={15} />} label="New connection…" why={model.addWhy} onClick={() => model.addOpen()} attr="data-new-connection" />
			<ToolButton icon={<FolderPlus size={15} />} label="New folder" why={model.changeWhy} onClick={() => void model.folderAdd('')} attr="data-new-folder" />
			<ToolButton icon={<ExportIcon sx={{ fontSize: 17 }} />} label="Export…" why={model.shownList.length === 0 && model.treeItemList.length === 0 ? 'There is nothing to write yet.' : model.changeWhy} onClick={() => { if (model.changeWhy) model.noticeSet('info', model.changeWhy); else model.exportOpen(selectedId ? [selectedId] : []); }} attr="data-export" />
			<ToolButton icon={<ImportIcon sx={{ fontSize: 17 }} />} label="Import…" why={model.changeWhy} onClick={() => void model.importPick()} attr="data-import" />
		</>
	);
});
