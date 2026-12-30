import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { ChevronRight, Folder, Plus, Trash2 } from 'lucide-react';
import { Box, Breadcrumbs, Button, ButtonBase, CircularProgress, Link, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { FormDialog, StatusChip } from '@wwf971/react-comp-misc/mui';
import { StepDialog } from '@wwf971/react-comp-misc/mui/StepDialog.jsx';
import { connectionKindLabelOf } from './file-connection.js';
import { SOURCE_NEW, accessLineOf, agentSaysOf, agentStateRead, driveRemoveSaysOf, shareNameOf, sourceHasShare, sourceIdOfConnection } from './file-drive.js';
import { ACCESS_LOCAL } from './file-format.js';
import { ConnectionKindPick, KindIcon, connectionAddStepListOf } from './FileConnectionAdd.jsx';
import './FileDrive.css';

// The questionnaire of a file access point (in the code: a drive), drawn: one question a step. What it
// lies on (a connection of the account, a NEW one made right there: its kind, its address and its account,
// tried at once; or a folder of the machine of an agent), the folder walked to (of an smb disk: the share
// first), its name and whether it is changed, with what will be made. ONE dialog for the portal Files
// (Home: Add a file access point…) and the portal Manage (Add…, Change…): each hands the DriveAdd its
// store holds (DriveAdd.js). FolderBrowse: a folder looked into, which Manage also walks a drive with.
// DriveRemoveDialog: the one question asked before an access point is removed, in both portals.

// a drive removed? what goes with it and what stays; pending until the service answered
export function DriveRemoveDialog({ name, linkCount = null, bookmarkCount = null, isPending = false, width = 'sm', onRemove, onClose }) {
	return (
		<FormDialog title={`Remove ${name}?`} width={width} isCloseDisabled={isPending} actionLabel="Remove" actionColor="error" actionIcon={isPending ? <CircularProgress size={13} color="inherit" /> : <Trash2 size={15} />}
			isDisabled={isPending} actionWhy={isPending ? 'It is being done.' : ''} onAction={onRemove} onClose={onClose} lead={driveRemoveSaysOf({ linkCount, bookmarkCount })}>
			{null}
		</FormDialog>
	);
}

// ------------------------------------------------------------ a folder looked into
//
// where it is (a click goes up), then its folders (a click goes in)
export function FolderBrowse({ rootLabel, partList, browse, onGo, emptyText = 'No folder in it.' }) {
	return (
		<Box className="fr-look">
			<Box className="fr-look-path">
				<Breadcrumbs separator={<ChevronRight size={12} />} aria-label="The folder looked into" sx={{ fontSize: 13 }}>
					<Link component="button" type="button" underline="hover" color={partList.length === 0 ? 'text.primary' : undefined} onClick={() => onGo([])}>{rootLabel}</Link>
					{partList.map((part, index) => (
						<Link key={`${index}-${part}`} component="button" type="button" underline="hover" color={index === partList.length - 1 ? 'text.primary' : undefined} onClick={() => onGo(partList.slice(0, index + 1))}>{part}</Link>
					))}
				</Breadcrumbs>
				{browse.state === 'loading' ? <CircularProgress size={12} sx={{ ml: 1 }} /> : null}
			</Box>
			<Box className="fr-look-list" role="list" aria-label="Its folders">
				{browse.state === 'error' ? <Typography variant="body2" color="error" sx={{ px: 1.5, py: 1 }}>{browse.message}</Typography> : null}
				{browse.state === 'ready' && browse.entryList.length === 0 ? <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1 }}>{emptyText}</Typography> : null}
				{browse.entryList.map((entry) => (
					<ButtonBase key={entry.name} className="fr-look-row" role="listitem" onClick={() => onGo([...partList, entry.name])}>
						<Folder size={14} aria-hidden="true" /><span>{entry.name}</span>
					</ButtonBase>
				))}
				{browse.message && browse.state === 'ready' ? <Typography variant="caption" color="text.secondary" sx={{ px: 1.5 }}>{browse.message}</Typography> : null}
			</Box>
		</Box>
	);
}

// ------------------------------------------- the questionnaire of a file access point

const toneColor = { success: 'success', warning: 'warning', error: 'error', info: 'info', default: 'default' };

// what it lies on: a new connection, the connections there are (each said with its agent), the machine of an agent
const DriveSource = observer(function DriveSource({ add: flow }) {
	const add = flow.value;
	if (!add) return null;
	const sourceList = flow.sourceList;
	// the agent most connections are of first, then by name
	const countOf = (agent) => sourceList.filter((source) => source.agentId === agent.agentId && source.connectionId).length;
	const agentList = [...flow.agentList].sort((one, other) => countOf(other) - countOf(one) || String(one.name).localeCompare(String(other.name)));
	const row = (source) => {
		const isChosen = add.sourceId === source.id;
		return (
			<ButtonBase key={source.id} role="radio" aria-checked={isChosen} className="fr-pick-row" data-source={source.id} data-chosen={isChosen ? '' : undefined} data-off={source.isDisabled ? '' : undefined} disabled={source.isDisabled}
				onClick={() => flow.set({ sourceId: source.id })}>
				<span className="fr-pick-mark" aria-hidden="true" />
				<KindIcon kind={source.kind} size={17} />
				<span className="fr-pick-text">
					<span className="fr-pick-line">
						<span className="fr-pick-name">{source.label}</span>
						{source.state && !source.isDisabled ? <StatusChip status={source.state.label} label={source.state.label} color={toneColor[source.state.tone] ?? 'default'} /> : null}
					</span>
					<span className="fr-pick-sub">{source.says}</span>
					{source.isDisabled && source.why ? <span className="fr-pick-why">{source.why}</span> : null}
				</span>
			</ButtonBase>
		);
	};
	const newWhy = flow.newWhy;
	return (
		<Box role="radiogroup" aria-label="What the access point lies on" className="fr-pick">
			<ButtonBase role="radio" aria-checked={add.sourceId === SOURCE_NEW} className="fr-pick-row" data-source={SOURCE_NEW} data-new="" data-chosen={add.sourceId === SOURCE_NEW ? '' : undefined} data-off={newWhy ? '' : undefined} disabled={Boolean(newWhy)}
				onClick={() => flow.set({ sourceId: SOURCE_NEW })}>
				<span className="fr-pick-mark" aria-hidden="true" />
				<Plus size={17} aria-hidden="true" />
				<span className="fr-pick-text">
					<span className="fr-pick-name">New connection…</span>
					<span className="fr-pick-sub">A network disk, a server: its address and its account, typed now</span>
					{newWhy ? <span className="fr-pick-why">{newWhy}</span> : null}
				</span>
			</ButtonBase>
			{/* a new one: what kind it is, asked right here */}
			{add.sourceId === SOURCE_NEW ? <ConnectionKindPick flow={flow.connectionAdd} /> : null}
			{agentList.map((agent) => {
				const read = agentStateRead(agent.state);
				return (
					<Box key={agent.agentId} className="fr-pick">
						<div className="fr-pick-head"><b>{agent.name}</b><span>{agentSaysOf(agent).label}{read.hostName ? ` · on ${read.hostName}` : ''}</span></div>
						{sourceList.filter((source) => source.agentId === agent.agentId).map(row)}
					</Box>
				);
			})}
			{/* a connection whose agent is no longer in the account */}
			{sourceList.filter((source) => !flow.agentGet(source.agentId)).map(row)}
		</Box>
	);
});

// the folder walked to: of an smb connection the shared folders it lists first (or one typed), then the
// folders below; of any other the folders from its root
const DriveFolder = observer(function DriveFolder({ add: flow }) {
	const add = flow.value;
	const source = flow.source;
	const [shareTyped, shareTypedSet] = useState('');
	const [isShareTyped, isShareTypedSet] = useState(false);
	const hasShare = sourceHasShare(source);
	const isLegacy = Boolean(source?.location);
	// looked into at once: the shares of a connection, the root of the others, the folder a drive lies in
	// (a place of the version before lists no share: one is typed)
	useEffect(() => {
		if (add && source && add.browse.state === 'idle' && !(isLegacy && add.partList.length === 0)) void flow.browse(add.partList);
	}, [flow, add, source, isLegacy]);
	if (!add || !source) return null;
	const isAtShares = hasShare && add.partList.length === 0;
	const isShareField = isAtShares && (isLegacy || isShareTyped || (add.browse.state === 'ready' && add.browse.entryList.length === 0));
	const share = shareNameOf(shareTyped);
	const access = flow.access;
	const rootLabel = source.kind === ACCESS_LOCAL ? '/' : source.label;
	return (
		<>
			{isLegacy && isAtShares && add.browse.state === 'idle' ? (
				<Box className="fr-look"><Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1.25 }}>Its folders are listed here once a share is named and looked into.</Typography></Box>
			) : (
				<FolderBrowse rootLabel={rootLabel} partList={add.partList} browse={add.browse} onGo={(partList) => void flow.browse(partList)}
					emptyText={isAtShares ? 'It lists no shared folder: type the name of one below.' : 'No folder in it.'} />
			)}
			{isShareField ? (
				<Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
					<TextField autoFocus={isLegacy} label="Shared folder (share)" value={shareTyped} placeholder="Data" onChange={(event) => shareTypedSet(event.target.value)}
						onKeyDown={(event) => { if (event.key === 'Enter' && share) void flow.browse([share]); }}
						helperText={`The name of a folder ${source.label} shares, as a computer of the network shows it`} sx={{ flex: 1 }} slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off' } }} />
					<Tooltip title={share ? 'List the folders of the share' : 'Type the name of the share first (Data, media).'}>
						<span><Button variant="outlined" disabled={!share || add.browse.state === 'loading'} onClick={() => void flow.browse([share])} sx={{ mt: 0.25 }}>Look into it</Button></span>
					</Tooltip>
				</Box>
			) : isAtShares && add.browse.state === 'ready' ? (
				<Box><Button size="small" variant="text" onClick={() => isShareTypedSet(true)} sx={{ ml: -0.75 }}>A shared folder that is not listed…</Button></Box>
			) : null}
			<div className="fr-look-says" data-look-says="">
				{flow.folderWhy && add.browse.state !== 'loading' ? flow.folderWhy : access ? <>The access point will be <b>{accessLineOf(access, flow.connectionList.concat(flow.connectionAdd.value?.made ? [flow.connectionAdd.value.made] : []))}</b>.</> : ''}
			</div>
		</>
	);
});

// what will be made, or what will change: said before the last press
const DriveMade = observer(function DriveMade({ add: flow, isBind }) {
	const add = flow.value;
	const source = flow.source;
	const access = flow.access;
	if (!add) return null;
	const made = flow.connectionAdd.value?.made;
	const connectionList = flow.connectionList.concat(made ? [made] : []);
	return (
		<Box component="dl" className="fr-made" data-made="">
			{isBind ? null : <><dt>Access point</dt><dd>{add.name.trim() || '–'}</dd></>}
			<dt>Through</dt><dd>{source ? (source.kind === ACCESS_LOCAL ? `The machine of ${source.agentName} itself: no connection` : `${source.label} (${connectionKindLabelOf(source.kind)}${add.sourceId === SOURCE_NEW ? ', the connection just made' : ''}), reached by ${source.agentName}`) : ''}</dd>
			<dt>Where it lies</dt><dd>{access ? accessLineOf(access, connectionList) : ''}</dd>
			{isBind ? <><dt>Kept</dt><dd>Its name, whether it is changed, and its public links. Bookmarks and links name a path of the access point: they lead to the same path below its new folder.</dd></> : (
				<>
					<dt>Changes</dt><dd>{add.isEditable ? 'Editable: its files may be changed from a page' : 'Read only'}</dd>
					<dt>On the disk</dt><dd>Nothing is written or copied: the access point is a name for the folder.</dd>
				</>
			)}
			{flow.refusal ? <><dt>Not done</dt><dd style={{ color: 'var(--mui-palette-error-main)' }} role="alert">{flow.refusal}</dd></> : null}
		</Box>
	);
});

// add: a DriveAdd (DriveAdd.js), held by the store of the portal that draws this
export const DriveAddDialog = observer(function DriveAddDialog({ add: flow }) {
	const add = flow.value;
	if (!add) return null;
	const isBind = Boolean(add.driveId);
	const driveBound = isBind ? flow.driveGet(add.driveId) : null;
	const source = flow.source;
	const isNew = add.sourceId === SOURCE_NEW;
	const chosen = isNew ? null : flow.sourceList.find((one) => one.id === add.sourceId) ?? null;
	const hasShare = sourceHasShare(source);
	const localWritable = source?.kind === ACCESS_LOCAL ? agentStateRead(flow.agentGet(source.agentId)?.state).capabilityLocal.isWritable : true;
	const editableWarn = add.isEditable && source?.kind === ACCESS_LOCAL && !localWritable;
	// a new connection: its kind is asked with what it lies on, its address in a step of its own
	const [kindStep, addressStep] = isNew ? connectionAddStepListOf(flow.connectionAdd, { isReachWanted: true, onUse: (connection) => flow.set({ sourceId: sourceIdOfConnection(connection.connectionId) }) }) : [];
	const stepList = [
		{
			id: 'source', label: 'Lies on', title: isBind ? `What does ${driveBound?.name ?? 'the access point'} lie on from now on?` : 'What does it lie on?',
			lead: 'A file access point is a folder reached through a connection: how your agent at home reaches a network disk or a server. Choose one of your connections, or make a new one here. A folder of the machine of an agent needs none.',
			body: <DriveSource add={flow} />,
			isReady: isNew ? !flow.newWhy && Boolean(kindStep?.isReady) : Boolean(chosen && !chosen.isDisabled), why: isNew ? kindStep?.why ?? '' : 'Choose a connection, a new one, or the machine of an agent.',
		},
		...(addressStep ? [addressStep] : []),
		{
			id: 'folder', label: 'Folder', title: hasShare ? 'Which shared folder, and which folder of it?' : 'Which folder is it?',
			lead: hasShare ? 'Choose a shared folder; it may be the access point as a whole, or walk on to a folder inside it.' : source?.kind === ACCESS_LOCAL ? 'Walk to the folder the access point is rooted at.' : 'The folder shown is the access point, or walk on to a folder inside it.',
			body: <DriveFolder add={flow} />,
			isReady: !flow.folderWhy, why: flow.folderWhy,
		},
		isBind ? {
			id: 'made', label: 'Change', title: 'What will change', body: <DriveMade add={flow} isBind />,
			isReady: !flow.isBusy, why: 'It is being done.',
		} : {
			id: 'name', label: 'Name', title: 'Its name, and whether it is changed',
			body: (
				<>
					<TextField label="Name" value={add.name} onChange={(event) => flow.set({ name: event.target.value, isNameTyped: true })} helperText="How the access point is called on Home" />
					<Box>
						<ToggleButtonGroup size="small" exclusive value={add.isEditable ? 'edit' : 'read'} onChange={(event, next) => { if (next) flow.set({ isEditable: next === 'edit' }); }} aria-label="Changes">
							<ToggleButton value="read" sx={{ px: 1.5 }}>Read only</ToggleButton>
							<ToggleButton value="edit" sx={{ px: 1.5 }}>Editable</ToggleButton>
						</ToggleButtonGroup>
						<Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
							Read only: nothing of it is changed from a page. Editable: folders and texts are made, files uploaded, renamed, copied, moved and deleted (a deleted file is gone, nothing keeps it). Changed later in its ⋯ on Home.
						</Typography>
						{editableWarn ? <Typography variant="caption" color="warning.main" component="div" sx={{ mt: 0.5 }}>This agent reads the folders of its machine and does not write them: a change will be refused until it is installed to write them (--host-mode rw).</Typography> : null}
					</Box>
					<Typography variant="subtitle2" sx={{ mt: 0.5 }}>What will be made</Typography>
					<DriveMade add={flow} isBind={false} />
				</>
			),
			isReady: Boolean(add.name.trim()) && !flow.isBusy, why: flow.isBusy ? 'It is being done.' : 'Give the access point a name.',
		},
	];
	return (
		<StepDialog title={isBind ? `Where ${driveBound?.name ?? 'the access point'} lies` : 'Add a file access point'} stepList={stepList} finishLabel={isBind ? 'Change' : 'Add the access point'}
			finishIcon={flow.isBusy ? <CircularProgress size={13} color="inherit" /> : undefined} onFinish={() => void flow.finish()} onClose={flow.close} startId={add.stepStart} />
	);
});
