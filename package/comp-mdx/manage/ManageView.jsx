import { useEffect, useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { AlertTriangle, Copy, Cpu, Folder, FolderOpen, FolderTree, HardDrive, Image, Link2, ListChecks, Monitor, Network, Pencil, Plug, Plus, RefreshCw, Server, Smartphone, Terminal, Trash2 } from 'lucide-react';
import { timeTextDisplay } from '@wwf971/react-doc';
import { Box, Button, CircularProgress, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, DataTable, Empty, Page, RowActions, Section, StatusChip, WhyDisabled } from '@wwf971/react-comp-misc/mui';
import { DeskBar, DeskBarDivider, DeskBarSpace } from '@wwf971/react-comp-misc/mui/desk';
import { FactTile, FactTileGrid } from '@wwf971/react-comp-misc/mui/FactTile.jsx';
import { PanelSplit } from '@wwf971/react-comp-misc/mui/PanelSplit.jsx';
import { StatusBar } from '@wwf971/react-comp-misc/mui/StatusBar.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import { PublicLinkPanel } from '@react-doc-package/public-link/comp-mdx/link/PublicLinkPanel.jsx';
import { PublicLinkStore } from '@react-doc-package/public-link/comp-mdx/link/PublicLinkStore.js';
import { PUBLIC_LINK_STATE_WORD, publicLinkStateOf, publicLinkTimeMsOf } from '@react-doc-package/public-link/comp-mdx/link/public-link.js';
import '@react-doc-package/public-link/comp-mdx/link/PublicLink.css';
import { CONNECTION_KIND_LIST, TREE_CONNECTION, capabilityOfKind, connectionAccountOf, connectionAddressOf, connectionHasSecret, connectionKindLabelOf, connectionOfAccess, connectionSaysOf, treeIdOf } from '../file/file-connection.js';
import { ACCESS_LOCAL, ACCESS_SMB, LINK_PERMISSION_READ, sharedUrlBuild } from '../file/file-format.js';
import { ConnectionDialogs, ConnectionView } from '../file/FileConnection.jsx';
import { KindIcon } from '../file/FileConnectionAdd.jsx';
import {
	PLACE_AGENT, PLACE_CONNECTION, PLACE_DRIVE, accessLineOf, agentSaysOf, agentStateRead, countTextOf, driveDirectSaysOf, driveIsOff, driveModeTextOf, driveSaysOf, folderTextOf, hostModeSaysOf, linkFolderListOf,
	linkGivesTextOf, locationAddressOf, managePlaceBuild, refusalOf, runModeTextOf,
} from './manage-format.js';
import { folderLinkApiBuild } from './manage-link.js';
import { DIALOG_PLACE, DIALOG_REMOVE, DIALOG_RENAME, SIDE_WIDTH_DEFAULT } from './ManageStore.js';
import { ManageDialog } from './ManageDialog.jsx';
import { ManageShell } from './ManageShell.jsx';

// The portal Manage drawn (../../doc/README.md#the-portal-manage): the agents of the account and the
// file access points (in the code: drives) each reaches, as a tree at the left (an agent a folder of its
// access points, each thing once) and the place shown at the right; the connections of the account are a
// place of their own (Connections, at the head of the side: ../file/FileConnection.jsx, the view the
// portal Files opens too):
//
//   ┌ bar ─ [switcher] Manage ────────────────────────────────────────── [Files] [account] ┐
//   ├ agents and their drives ┬ the overview | an agent | a drive ─────────────────────────┤
//   │ ▾ raspi 5   online      │ its head: name, state, what is done to it                  │
//   │     Data               │ its parts, each a section                                   │
//   │ ▸ office    away       │                                                             │
//   ├─────────────────────────┴─────────────────────────────────────────────────────────────┤
//   │ what the last change was told                                                    [↻] │
//   └───────────────────────────────────────────────────────────────────────────────────────┘
//
// Every form is a dialog (ManageDialog.jsx); a click on a row enters what it names.

const plural = (count, word, words = `${word}s`) => `${countTextOf(count)} ${Number(count) === 1 ? word : words}`;
// the kinds of connection the machine of an agent has what it needs for: { main, sub }
function kindSaysOf(state) {
	const saidList = CONNECTION_KIND_LIST.map((kind) => ({ kind, ...capabilityOfKind(state, kind) }));
	const yesList = saidList.filter((one) => one.isSupported).map((one) => connectionKindLabelOf(one.kind));
	const noList = saidList.filter((one) => !one.isSupported);
	return { main: yesList.length ? yesList.join(', ') : 'None', sub: noList.length ? noList.map((one) => `${connectionKindLabelOf(one.kind)}: ${one.why}`).join(' ') : 'asked by requests of its own: nothing is mounted' };
}
const timeText = (ms) => (ms ? timeTextDisplay(new Date(Number(ms))) : '');
const toneColor = { success: 'success', warning: 'warning', error: 'error', info: 'info', default: 'default' };
const LINK_STATE_COLOR = { active: 'success', expired: 'warning', revoked: 'default' };
const hrefNow = () => (typeof window === 'undefined' ? undefined : window.location.href);

function AgentChip({ agent }) {
	const says = agentSaysOf(agent);
	return <Tooltip title={says.says}><span><StatusChip status={says.label} label={says.label} color={toneColor[says.tone] ?? 'default'} /></span></Tooltip>;
}

function DriveChip({ drive }) {
	const says = driveSaysOf(drive);
	return <Tooltip title={says.says}><span><StatusChip status={says.label} label={says.label} color={toneColor[says.tone] ?? 'default'} /></span></Tooltip>;
}

function DriveModeChip({ drive }) {
	const isEditable = drive?.setting?.isEditable === true;
	return (
		<Tooltip title={isEditable ? 'Its files may be changed from a page: made, uploaded, renamed, copied, moved, deleted' : 'Nothing of it is changed from a page'}>
			<span><StatusChip status={driveModeTextOf(drive)} label={driveModeTextOf(drive)} color={isEditable ? 'info' : 'default'} /></span>
		</Tooltip>
	);
}

// ------------------------------------------------------------------------ the side

const ManageSide = observer(function ManageSide({ store }) {
	const place = store.place;
	const selectedId = place.kind ? managePlaceBuild(place.kind, place.id) : null;
	const menuOf = (item) => {
		if (item.kind === PLACE_AGENT) {
			const agent = item.thing;
			const isHolding = store.driveListOfAgent(agent.agentId).length > 0;
			return [
				{ label: 'Install…', onClick: () => void store.installOpen(agent.agentId) },
				{ label: 'Add a file access point…', isDisabled: !agent.isOnline, onClick: () => store.driveAddOpen({ agentId: agent.agentId }) },
				{ label: 'New connection…', isDisabled: Boolean(store.connection.addWhy) || !agent.isOnline, onClick: () => store.connection.addOpen({ agentId: agent.agentId }) },
				{ label: 'Rename…', onClick: () => store.dialogOpen({ kind: DIALOG_RENAME, placeKind: PLACE_AGENT, id: agent.agentId, name: agent.name }) },
				'divider',
				{ label: isHolding ? 'Remove (remove its access points, or give them another agent, first)' : 'Remove…', isDisabled: isHolding, color: 'error', onClick: () => store.dialogOpen({ kind: DIALOG_REMOVE, placeKind: PLACE_AGENT, id: agent.agentId, name: agent.name }) },
			];
		}
		const drive = item.thing;
		const isOff = driveIsOff(drive);
		return [
			{ label: 'Check now', isDisabled: !drive.isAgentOnline || isOff, onClick: () => void store.driveCheck(drive.driveId) },
			{ label: 'Rename…', onClick: () => store.dialogOpen({ kind: DIALOG_RENAME, placeKind: PLACE_DRIVE, id: drive.driveId, name: drive.name }) },
			// off: kept and listed, read by nothing, on any device; its public links open nothing
			{ label: isOff ? 'Turn on' : 'Turn off', isDisabled: Boolean(store.busy), onClick: () => void store.driveDisabledSet(drive.driveId, !isOff) },
			'divider',
			{ label: 'Remove…', color: 'error', onClick: () => store.dialogOpen({ kind: DIALOG_REMOVE, placeKind: PLACE_DRIVE, id: drive.driveId, name: drive.name }) },
		];
	};
	return (
		<Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, borderRight: 1, borderColor: 'divider', bgcolor: 'var(--frm-ground-side)' }}>
			<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, px: 1.25, py: 0.75, flex: 'none' }}>
				<Button size="small" variant="text" startIcon={<FolderTree size={14} />} onClick={() => store.placeGo()} sx={{ fontWeight: place.kind ? 400 : 600, justifyContent: 'flex-start' }}>Agents and access points</Button>
				<Button size="small" variant="text" startIcon={<Plug size={14} />} onClick={() => store.connectionGo()} sx={{ fontWeight: place.kind === PLACE_CONNECTION ? 600 : 400, justifyContent: 'flex-start' }} data-side-connections="">Connections</Button>
			</Box>
			<Box sx={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', overscrollBehaviorY: 'contain', display: 'flex', flexDirection: 'column' }}>
				{store.treeItemList.length === 0 ? <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>No agent yet.</Typography> : (
					<TreeView
						label="The agents and the file access points each reaches"
						itemList={store.treeItemList}
						selectedId={selectedId}
						onOpen={store.treeOpen}
						onFolderOpen={store.treeOpen}
						foldedIdList={store.treeFoldedIdList}
						onFoldedChange={store.treeFoldedSet}
						iconOf={(item) => (item.kind === PLACE_AGENT ? <Server size={14} /> : <HardDrive size={14} />)}
						noteOf={(item) => (item.kind === PLACE_AGENT ? agentSaysOf(item.thing).label.toLowerCase() : (driveSaysOf(item.thing).tone === 'success' ? '' : driveSaysOf(item.thing).label.toLowerCase()))}
						isDimmedOf={(item) => (item.kind === PLACE_AGENT ? !item.thing.isOnline : !item.thing.isAgentOnline || driveIsOff(item.thing))}
						menuOf={menuOf}
						spaceMenuOf={() => [
							{ label: 'Add an agent', onClick: () => void store.agentAdd() },
							{ label: 'Add a file access point…', isDisabled: store.agentList.length === 0, onClick: () => store.driveAddOpen() },
						]}
						sx={{ flex: '1 0 auto' }}
					/>
				)}
			</Box>
		</Box>
	);
});

// ---------------------------------------------------------------------- the overview

// every public link of the space, the newest first: which folder of which drive, what it gives, its state
const LinkTable = observer(function LinkTable({ store, sharedUrlGet }) {
	const rowList = store.linkList.map((link) => ({ ...link, drive: store.driveGet(link.target?.driveId), stateNow: publicLinkStateOf(link) }));
	const copy = (link) => {
		const url = sharedUrlBuild(sharedUrlGet(), link.key, hrefNow());
		if (url) store.copy(url, 'the address of the link');
		else store.noticeSet('This page does not know where a public link opens (its config SharedUrl, or its portal Shared).', true);
	};
	return (
		<DataTable
			tableId="file-remote-link" rowList={rowList} rowKey={(row) => row.linkId} empty="No public link yet. A link is issued for a folder: in the portal Files on the folder, or here on the page of its access point."
			onRowClick={(row) => { if (row.drive) store.placeGo(PLACE_DRIVE, row.drive.driveId); }}
			columnList={[
				{ key: 'drive', title: 'Access point', isNoWrap: true, render: (row) => <Typography variant="body2" fontWeight={600}>{row.drive?.name ?? 'an access point no longer here'}</Typography> },
				{ key: 'folder', title: 'Folder', render: (row) => folderTextOf(row.target?.path) },
				{ key: 'gives', title: 'Gives', isNoWrap: true, widthSample: 'Its subfolders too', render: (row) => linkGivesTextOf(row) },
				{ key: 'state', title: 'State', isNoWrap: true, render: (row) => <StatusChip status={row.stateNow} label={PUBLIC_LINK_STATE_WORD[row.stateNow] ?? row.stateNow} color={LINK_STATE_COLOR[row.stateNow] ?? 'default'} /> },
				{ key: 'end', title: 'Ends', isNoWrap: true, widthSample: '2026-12-14 21:30 +09', render: (row) => (row.timeExpire ? timeText(publicLinkTimeMsOf(row.timeExpire)) : 'no end') },
				{ key: 'note', title: 'Note', render: (row) => row.note || '' },
				{
					key: 'action', title: '', widthMin: 40, render: (row) => (
						<RowActions slotList={[{
							key: 'copy', node: (
								<Tooltip title={row.stateNow === 'revoked' ? 'A revoked link opens nothing' : 'Copy its address'}>
									<span><IconButton size="small" aria-label="Copy the address of the link" disabled={row.stateNow === 'revoked'} onClick={() => copy(row)}><Copy size={14} /></IconButton></span>
								</Tooltip>
							),
						}]} />
					),
				},
			]}
		/>
	);
});

const ManageOverview = observer(function ManageOverview({ store, sharedUrlGet }) {
	const agentRowList = store.agentList.map((agent) => ({ ...agent, driveNameList: store.driveListOfAgent(agent.agentId).map((drive) => drive.name) }));
	const addDriveWhy = store.agentList.length === 0 ? 'A file access point is reached by an agent: add an agent first, and install it on a machine of the network the disk is on.' : '';
	return (
		<Page title="Agents and file access points" lead="A local agent runs on a machine at home. A connection is how it reaches a storage: the address of a network disk or a server, and an account. A file access point is a folder reached through a connection (or a folder of the agent's own machine), opened as a tile in Files. Nothing of a file is kept here: the agent is asked each time, and nothing at home is opened to the internet."
			action={(
				<>
					<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy="Another change is running." onClick={() => void store.agentAdd()}>Add agent</ActionButton>
					<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.connection.addWhy)} disabledWhy={store.connection.addWhy} onClick={() => store.connection.addOpen()}>New connection…</ActionButton>
					<ActionButton variant="contained" icon={<Plus size={14} />} disabled={Boolean(addDriveWhy)} disabledWhy={addDriveWhy} onClick={() => store.driveAddOpen()}>Add a file access point…</ActionButton>
				</>
			)}>
			<Section title="Agents">
				<DataTable
					tableId="file-remote-agent" rowList={agentRowList} rowKey={(row) => row.agentId} onRowClick={(row) => store.placeGo(PLACE_AGENT, row.agentId)}
					empty="No agent yet. Add one, then install it on a machine at home."
					columnList={[
						{ key: 'name', title: 'Agent', isNoWrap: true, render: (row) => <Typography variant="body2" fontWeight={600}>{row.name}</Typography> },
						{ key: 'state', title: 'State', isNoWrap: true, render: (row) => <AgentChip agent={row} /> },
						{ key: 'machine', title: 'Machine', render: (row) => agentStateRead(row.state).hostName || '–' },
						{ key: 'version', title: 'Version', isNoWrap: true, render: (row) => agentStateRead(row.state).version || '–' },
						{ key: 'drive', title: 'File access points it reaches', render: (row) => (row.driveNameList.length ? row.driveNameList.join(', ') : '–') },
						{ key: 'seen', title: 'Last heard', isNoWrap: true, widthSample: '2026-12-14 21:30 +09', render: (row) => timeText(row.timeSeenMs) || 'never' },
					]}
				/>
			</Section>
			<Section title="Connections" lead="How the agents reach the disks. Their folders, their export and their import: Connections, at the head of the side."
				action={<ActionButton variant="outlined" icon={<Plug size={14} />} onClick={() => store.connectionGo()}>Open Connections</ActionButton>}>
				<ConnectionTable store={store} connectionList={store.connection.shownList} tableId="file-remote-connection" empty="No connection yet." isAgentShown />
			</Section>
			<Section title="File access points">
				<DriveTable store={store} driveList={store.driveList} tableId="file-remote-drive" empty="No file access point yet." isAgentShown />
			</Section>
			<Section title="Public links" lead="Whoever holds a link reads its folder without an account, until the link ends or is revoked. A link never changes anything.">
				<LinkTable store={store} sharedUrlGet={sharedUrlGet} />
			</Section>
		</Page>
	);
});

// the connections of the space, or of one agent: a click shows the connection among the others (Connections)
const ConnectionTable = observer(function ConnectionTable({ store, connectionList, tableId, empty, isAgentShown = false }) {
	const model = store.connection;
	return (
		<DataTable
			tableId={tableId} rowList={connectionList} rowKey={(row) => row.connectionId} onRowClick={(row) => store.connectionGo(treeIdOf(TREE_CONNECTION, row.connectionId))} empty={empty}
			columnList={[
				{ key: 'name', title: 'Connection', isNoWrap: true, render: (row) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}><KindIcon kind={row.kind} size={15} /><Typography variant="body2" fontWeight={600}>{row.name}</Typography></Box> },
				{ key: 'kind', title: 'Kind', isNoWrap: true, render: (row) => connectionKindLabelOf(row.kind) },
				...(isAgentShown ? [{ key: 'agent', title: 'Reached by', isNoWrap: true, render: (row) => store.agentGet(row.agentId)?.name ?? '–' }] : []),
				{ key: 'address', title: 'Address', render: (row) => connectionAddressOf(row) },
				{ key: 'account', title: 'Account', render: (row) => connectionAccountOf(row) },
				// (the overview has the agent in a column of its own: the password is said on the page of the agent)
				...(isAgentShown ? [] : [{ key: 'secret', title: 'Password', isNoWrap: true, render: (row) => { const has = connectionHasSecret(row); return has === null ? '–' : has ? 'kept at the agent' : 'not set'; } }]),
				{ key: 'state', title: 'State', isNoWrap: true, render: (row) => { const says = connectionSaysOf(row, { isAgentOnline: store.agentGet(row.agentId)?.isOnline === true }); return <Tooltip title={says.says}><span><StatusChip status={says.label} label={says.label} color={toneColor[says.tone] ?? 'default'} /></span></Tooltip>; } },
				{ key: 'point', title: 'Access points', isNoWrap: true, render: (row) => countTextOf(model.driveListOf(row).length) },
			]}
		/>
	);
});

// the drives of the space, or of one agent
const DriveTable = observer(function DriveTable({ store, driveList, tableId, empty, isAgentShown = false }) {
	return (
		<DataTable
			tableId={tableId} rowList={driveList} rowKey={(row) => row.driveId} onRowClick={(row) => store.placeGo(PLACE_DRIVE, row.driveId)} empty={empty}
			columnList={[
				{ key: 'name', title: 'Access point', isNoWrap: true, render: (row) => <Typography variant="body2" fontWeight={600}>{row.name}</Typography> },
				...(isAgentShown ? [{ key: 'agent', title: 'Reached by', isNoWrap: true, render: (row) => store.agentGet(row.agentId)?.name ?? '–' }] : []),
				{ key: 'access', title: 'Where it lies', render: (row) => accessLineOf(row.access, store.connection.shownList) },
				{ key: 'state', title: 'State', isNoWrap: true, render: (row) => <DriveChip drive={row} /> },
				{ key: 'mode', title: 'Changes', isNoWrap: true, render: (row) => <DriveModeChip drive={row} /> },
				{ key: 'direct', title: 'Direct mode', isNoWrap: true, render: (row) => driveDirectSaysOf(row).main },
			]}
		/>
	);
});

// ------------------------------------------------------------------------- an agent

const ManageAgent = observer(function ManageAgent({ store, agent }) {
	const state = agentStateRead(store.agentStateOf(agent.agentId));
	const detail = store.agentDetailById[agent.agentId];
	const driveList = store.driveListOfAgent(agent.agentId);
	// a space of the version before: the network places the agent knows stand for its connections
	const locationList = store.locationListOf(agent.agentId);
	const awayWhy = agent.isOnline ? '' : 'The agent is away: what it knows is changed while it answers.';
	const busyWhy = store.busy ? 'Another change is running.' : '';
	const hostSays = hostModeSaysOf(state);
	// the kinds of connection its machine has what it needs for, and why not the others
	const kindSays = kindSaysOf(store.agentStateOf(agent.agentId));
	const addDriveWhy = agent.isOnline ? '' : 'The agent is away: it cannot look into its folders now.';
	// a place a drive names is not forgotten: the drive would lead nowhere
	const driveNameListOfPlace = (name) => driveList.filter((drive) => drive.access?.kind === ACCESS_SMB && drive.access.location === name).map((drive) => drive.name);
	return (
		<Page title={agent.name} badge={<AgentChip agent={agent} />}
			sub={<Typography variant="body2" color="text.secondary">A local agent{state.hostName ? ` on ${state.hostName}` : ''}{agent.timeSeenMs ? `, last heard ${timeText(agent.timeSeenMs)}` : ''}</Typography>}
			action={(
				<>
					<Tooltip title="Rename"><IconButton size="small" aria-label="Rename the agent" onClick={() => store.dialogOpen({ kind: DIALOG_RENAME, placeKind: PLACE_AGENT, id: agent.agentId, name: agent.name })}><Pencil size={15} /></IconButton></Tooltip>
					<ActionButton variant="outlined" icon={<Terminal size={14} />} onClick={() => void store.installOpen(agent.agentId)}>Install…</ActionButton>
					<ActionButton variant="outlined" color="error" icon={<Trash2 size={14} />} disabled={driveList.length > 0} disabledWhy={`It reaches ${driveList.length === 1 ? 'an access point' : `${driveList.length} drives`}: give ${driveList.length === 1 ? 'it' : 'them'} another agent, or remove ${driveList.length === 1 ? 'it' : 'them'}, first.`}
						onClick={() => store.dialogOpen({ kind: DIALOG_REMOVE, placeKind: PLACE_AGENT, id: agent.agentId, name: agent.name })}>Remove…</ActionButton>
				</>
			)}>
			{!agent.timeSeenMs ? (
				<Section>
					<Empty>
						This agent has not connected yet. <Button size="small" onClick={() => void store.installOpen(agent.agentId)}>Install it…</Button> on a machine at home that reaches your disk.
					</Empty>
				</Section>
			) : null}
			<Section title="The machine" titleAction={detail?.state === 'loading' ? <CircularProgress size={14} /> : (
				<Tooltip title="Ask the agent again"><span><IconButton size="small" aria-label="Ask the agent again" disabled={!agent.isOnline} onClick={() => void store.agentRead(agent.agentId)}><RefreshCw size={14} /></IconButton></span></Tooltip>
			)}>
				<FactTileGrid columnCount={3}>
					<FactTile icon={<Cpu size={18} />} caption="Runs as" main={runModeTextOf(state.runMode)} sub={state.version ? `version ${state.version}` : ''} />
					<FactTile icon={<Monitor size={18} />} caption="Machine" main={state.hostName || '–'} sub={state.platform} />
					<FactTile icon={<ListChecks size={18} />} caption="Working on" main={state.jobRunning ? plural(state.jobRunning, 'job') : 'nothing'} sub={state.jobWaiting ? `${plural(state.jobWaiting, 'job')} waiting` : 'copies, moves, deletes and large files are its jobs'} />
					<FactTile icon={<Network size={18} />} tone={state.capabilitySmb.isSupported ? 'success.main' : 'text.secondary'} caption="Kinds of connection" main={kindSays.main} sub={kindSays.sub} title={kindSays.sub} />
					<FactTile icon={<Folder size={18} />} tone={hostSays.isOn ? 'success.main' : 'text.secondary'} caption="Folders of its machine" main={hostSays.main} sub={hostSays.sub} title={hostSays.sub} />
					<FactTile icon={<Image size={18} />} tone={state.capabilityThumb.isSupported ? 'success.main' : 'text.secondary'} caption="Small pictures" main={state.capabilityThumb.isSupported ? 'Yes' : 'No'} sub={state.capabilityThumb.isSupported ? 'a list of pictures shows each small' : state.capabilityThumb.why} title={state.capabilityThumb.why} />
				</FactTileGrid>
				{detail?.state === 'error' ? <Typography variant="body2" color="error" sx={{ mt: 1 }}>{detail.message}</Typography> : null}
			</Section>
			{store.connection.isServed ? (
				<Section title="Connections" lead="How this agent reaches the disks: an address and an account each. A password stays at the agent: it is never shown again. A click shows a connection among the others, with its file access points."
					action={<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(awayWhy || store.connection.addWhy)} disabledWhy={awayWhy || store.connection.addWhy} onClick={() => store.connection.addOpen({ agentId: agent.agentId })}>New connection…</ActionButton>}>
					<ConnectionTable store={store} connectionList={store.connection.shownList.filter((one) => one.agentId === agent.agentId)} tableId="file-remote-agent-connection" empty="It reaches no connection yet." />
				</Section>
			) : (
				<Section title="Connections" lead="The service of this account is of the version before: its connections are the network disks this agent knows, changed here at the agent. A shared folder of one may be a file access point. A password stays at the agent: it is never shown again."
					action={<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(awayWhy || busyWhy)} disabledWhy={awayWhy || busyWhy} onClick={() => store.dialogOpen({ kind: DIALOG_PLACE, agentId: agent.agentId, location: null })}>Add connection…</ActionButton>}>
					<DataTable
						tableId="file-remote-place" rowList={locationList} rowKey={(row) => row.name} empty="No connection yet."
						onRowClick={agent.isOnline ? (row) => store.dialogOpen({ kind: DIALOG_PLACE, agentId: agent.agentId, location: row }) : undefined}
						columnList={[
							{ key: 'name', title: 'Connection', isNoWrap: true, render: (row) => <Typography variant="body2" fontWeight={600}>{row.name}</Typography> },
							{ key: 'host', title: 'Machine', isNoWrap: true, render: (row) => locationAddressOf(row) },
							{ key: 'user', title: 'Account', render: (row) => (row.domain ? `${row.domain}\\${row.user}` : row.user || '–') },
							{ key: 'password', title: 'Password', isNoWrap: true, render: (row) => (row.hasPassword === false ? 'none' : 'kept at the agent') },
							{ key: 'direct', title: 'Direct mode', isNoWrap: true, widthSample: 'Offered Not offered', render: (row) => (
								<WhyDisabled why={awayWhy || busyWhy}>
									<Tooltip title={awayWhy || busyWhy ? '' : 'Offered: a phone at home may ask this disk itself; the agent hands it the account, sealed. Not offered: the account never leaves the agent'}>
										<ToggleButtonGroup size="small" exclusive value={row.isDirectOffered !== false ? 'on' : 'off'} disabled={Boolean(awayWhy || busyWhy)} onClick={(event) => event.stopPropagation()}
											onChange={(event, next) => { if (next) void store.placeDirectSet(agent.agentId, row, next === 'on'); }} aria-label={`Direct mode of ${row.name}`}>
											<ToggleButton value="on" sx={{ px: 1, py: 0.25 }}>Offered</ToggleButton>
											<ToggleButton value="off" sx={{ px: 1, py: 0.25 }}>Not offered</ToggleButton>
										</ToggleButtonGroup>
									</Tooltip>
								</WhyDisabled>
							) },
							{
								key: 'action', title: '', widthMin: 40, render: (row) => {
									const nameList = driveNameListOfPlace(row.name);
									const why = awayWhy || busyWhy || (nameList.length ? `${nameList.join(', ')} ${nameList.length === 1 ? 'lies' : 'lie'} on it: remove ${nameList.length === 1 ? 'that access point' : 'those access points'}, or say where ${nameList.length === 1 ? 'it lies' : 'they lie'} now, first.` : '');
									return (
										<RowActions slotList={[{ key: 'remove', node: <Tooltip title={why || 'Forget this connection'}><span><IconButton size="small" aria-label={`Forget the connection ${row.name}`} disabled={Boolean(why)} onClick={() => void store.placeRemove(agent.agentId, row.name)}><Trash2 size={14} /></IconButton></span></Tooltip> }]} />
									);
								},
							},
						]}
					/>
				</Section>
			)}
			<Section title="File access points it reaches" action={<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(addDriveWhy)} disabledWhy={addDriveWhy} onClick={() => store.driveAddOpen({ agentId: agent.agentId })}>Add a file access point…</ActionButton>}>
				<DriveTable store={store} driveList={driveList} tableId="file-remote-agent-drive" empty="It reaches no file access point yet." />
			</Section>
		</Page>
	);
});

// -------------------------------------------------------------------------- a drive

// what the last Check now said, in a line
function checkLineOf(check) {
	if (!check || check.state === 'loading') return null;
	if (check.state === 'error') return { text: `Checked ${timeText(check.timeMs)}: ${check.message}`, color: 'error' };
	const value = check.value ?? {};
	if (!value.isReached) return { text: `Checked ${timeText(check.timeMs)}: its agent does not reach the folder${value.message ? ` (${value.message})` : ''}.`, color: 'error' };
	return { text: `Checked ${timeText(check.timeMs)}: its agent reaches the folder, and ${value.isWritable ? 'may write in it' : `may not write in it${value.message ? ` (${value.message})` : ''}`}.`, color: value.isWritable ? 'text.secondary' : 'warning.main' };
}

const DriveSettingForm = observer(function DriveSettingForm({ store, drive }) {
	const draft = store.settingDraft;
	if (!draft) return null;
	const isDirty = store.isSettingDirty;
	const check = store.checkById[drive.driveId];
	const state = agentStateRead(store.agentStateOf(drive.agentId));
	// an editable drive where its agent may not write: every change would be refused
	const readOnlyWhy = !draft.isEditable ? ''
		: drive.access?.kind === ACCESS_LOCAL && drive.isAgentOnline && !state.capabilityLocal.isWritable ? 'The access point lies on the machine of its agent, which reads its machine and does not write it: every change would be refused until the agent is installed to write it (--host-mode rw).'
			: check?.state === 'ready' && check.value?.isReached && check.value?.isWritable === false ? 'Its agent may not write in the folder (Check now said so): every change would be refused until the account of its connection may write there.'
				: '';
	return (
		<Box className="frm-setting">
			<Box className="frm-setting-row">
				<Box sx={{ minWidth: 0 }}>
					<Typography variant="body2" fontWeight={600}>In use, or off</Typography>
					<Typography variant="caption" color="text.secondary">In use: its folders are read, on every device, and its public links open them. Off: the access point is kept with its name, its links and its bookmarks, but nothing reads it and its links open nothing, until it is turned on again. Nothing on the disk changes either way.</Typography>
				</Box>
				<Box sx={{ display: 'flex', gap: 1, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
					<ToggleButtonGroup size="small" exclusive value={draft.isDisabled ? 'off' : 'on'} onChange={(event, next) => { if (next) store.settingDraftSet({ isDisabled: next === 'off' }); }} aria-label="In use">
						<ToggleButton value="on" sx={{ px: 1.5 }}>In use</ToggleButton>
						<ToggleButton value="off" sx={{ px: 1.5 }}>Off</ToggleButton>
					</ToggleButtonGroup>
				</Box>
			</Box>
			<Box className="frm-setting-row">
				<Box sx={{ minWidth: 0 }}>
					<Typography variant="body2" fontWeight={600}>Read only, or editable</Typography>
					<Typography variant="caption" color="text.secondary">Read only: nothing of the access point is changed from a page. Editable: folders and texts are made, files uploaded, renamed, copied, moved and deleted. A deleted file is gone: nothing here keeps it.</Typography>
				</Box>
				<Box sx={{ display: 'flex', gap: 1, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
					<ToggleButtonGroup size="small" exclusive value={draft.isEditable ? 'edit' : 'read'} onChange={(event, next) => { if (next) store.settingDraftSet({ isEditable: next === 'edit' }); }} aria-label="Changes">
						<ToggleButton value="read" sx={{ px: 1.5 }}>Read only</ToggleButton>
						<ToggleButton value="edit" sx={{ px: 1.5 }}>Editable</ToggleButton>
					</ToggleButtonGroup>
				</Box>
			</Box>
			{readOnlyWhy ? (
				<Box className="frm-warning" role="status"><AlertTriangle size={15} aria-hidden="true" /><Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{readOnlyWhy}</Typography></Box>
			) : null}
			<Box sx={{ display: 'flex', gap: 1, alignItems: 'center', justifyContent: 'flex-end', pt: 1 }}>
				<Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>{isDirty ? 'Not saved' : 'No changes'}</Typography>
				<Button size="small" variant="text" disabled={!isDirty} onClick={store.settingDraftCancel}>Cancel</Button>
				<ActionButton size="small" variant="contained" disabled={!isDirty || Boolean(store.busy)} disabledWhy={store.busy ? 'Another change is running.' : 'Nothing was changed.'} onClick={() => void store.settingSave()}>Save</ActionButton>
			</Box>
		</Box>
	);
});

// the public links of a drive, a folder each: the folder, then its links (the panel of the package
// public-link, which issues, changes, revokes and forgets them)
const DriveLinks = observer(function DriveLinks({ store, drive, sharedUrlGet }) {
	const linkStoreByPath = useRef(new Map());
	useEffect(() => {
		const held = linkStoreByPath.current;
		return () => {
			for (const one of held.values()) one.dispose();
			held.clear();
		};
	}, [drive.driveId]);
	const folderNew = store.linkFolderNew?.driveId === drive.driveId ? store.linkFolderNew : null;
	const folderList = linkFolderListOf(store.linkListOfDrive(drive.driveId), (link) => publicLinkStateOf(link));
	if (folderNew && !folderList.some((one) => one.path === folderNew.path)) folderList.push({ path: folderNew.path, linkList: [], countActive: 0 });
	const linkStoreOf = (path) => {
		const held = linkStoreByPath.current;
		if (!held.has(path)) {
			held.set(path, new PublicLinkStore({
				api: folderLinkApiBuild({ api: store.api, driveId: drive.driveId, path, keyAdd: store.linkKeyAdd, onChange: () => void store.linkLoad() }),
				target: { driveId: drive.driveId, path },
				urlBuild: (link) => sharedUrlBuild(sharedUrlGet(), link.key, hrefNow()),
				refusalTextGet: (result) => refusalOf(result).text,
			}));
		}
		return held.get(path);
	};
	// a folder just chosen for a link: the dialog of a new link opens once
	useEffect(() => {
		if (!folderNew?.isIssueWanted) return;
		linkStoreOf(folderNew.path).view.issueOpen();
		store.linkFolderIssueDone();
	});
	if (folderList.length === 0) return <Empty>No public link of this access point yet.</Empty>;
	return (
		<Box>
			{folderList.map((folder) => (
				<Box key={folder.path} className="frm-link-folder">
					<Box className="frm-link-folder-head"><Folder size={15} aria-hidden="true" /><span>{folderTextOf(folder.path)}</span></Box>
					<PublicLinkPanel store={linkStoreOf(folder.path)} title="" targetLabel="this folder" durationSecDefault={86400} tableId="file-remote-folder-link"
						permissionFixedList={[{ id: LINK_PERMISSION_READ, why: 'a link that reads nothing opens nothing.' }]} />
				</Box>
			))}
		</Box>
	);
});

const ManageDrive = observer(function ManageDrive({ store, drive, sharedUrlGet, onDriveOpen }) {
	const agent = store.agentGet(drive.agentId);
	const connectionList = store.connection.shownList;
	const connection = connectionOfAccess(drive.access, drive.agentId, connectionList);
	const isOff = driveIsOff(drive);
	const offWhy = isOff ? 'The access point is turned off: nothing of it is asked until it is turned on (In use, below).' : '';
	const awayWhy = drive.isAgentOnline ? '' : 'Its agent is away: it is asked when it is back.';
	const busyWhy = store.busy ? 'Another change is running.' : '';
	const check = store.checkById[drive.driveId];
	const checkLine = checkLineOf(check);
	const direct = driveDirectSaysOf(drive);
	const accessLine = accessLineOf(drive.access, connectionList);
	return (
		<Page title={drive.name}
			badge={<Box sx={{ display: 'inline-flex', gap: 0.75 }}><DriveChip drive={drive} /><DriveModeChip drive={drive} /></Box>}
			sub={<Typography variant="body2" color="text.secondary">{isOff ? 'Turned off. ' : ''}Reached by {agent ? agent.name : 'an agent no longer here'}{drive.isAgentOnline ? '' : ' (away)'}, at {accessLine}</Typography>}
			action={(
				<>
					<Tooltip title="Rename"><IconButton size="small" aria-label="Rename the access point" onClick={() => store.dialogOpen({ kind: DIALOG_RENAME, placeKind: PLACE_DRIVE, id: drive.driveId, name: drive.name })}><Pencil size={15} /></IconButton></Tooltip>
					{onDriveOpen ? <ActionButton variant="contained" icon={<FolderOpen size={14} />} disabled={isOff} disabledWhy={offWhy} onClick={() => onDriveOpen(drive.driveId)}>Open</ActionButton> : null}
					<ActionButton variant="outlined" icon={check?.state === 'loading' ? <CircularProgress size={14} /> : <RefreshCw size={14} />} disabled={Boolean(offWhy || awayWhy || check?.state === 'loading')} disabledWhy={offWhy || awayWhy || 'It is being asked.'} onClick={() => void store.driveCheck(drive.driveId)}>Check now</ActionButton>
					<ActionButton variant="outlined" color="error" icon={<Trash2 size={14} />} disabled={Boolean(busyWhy)} disabledWhy={busyWhy} onClick={() => store.dialogOpen({ kind: DIALOG_REMOVE, placeKind: PLACE_DRIVE, id: drive.driveId, name: drive.name })}>Remove…</ActionButton>
				</>
			)}>
			<Section title="Where it lies" action={<ActionButton variant="outlined" icon={<Link2 size={14} />} disabled={Boolean(busyWhy)} disabledWhy={busyWhy} onClick={() => store.driveAddOpen({ driveId: drive.driveId })}>Change…</ActionButton>}
				lead="An access point is a name for a folder: nothing of it is kept here. Its agent is asked for every list and every file, so the access point waits while its agent is away.">
				<FactTileGrid columnCount={3}>
					<FactTile icon={<Server size={18} />} caption="Reached by" main={agent?.name ?? '–'} sub={agent ? agentSaysOf(agent).label : 'removed'} onClick={agent ? () => store.placeGo(PLACE_AGENT, agent.agentId) : undefined} actionLabel="Open the agent" />
					<FactTile icon={drive.access?.kind === ACCESS_LOCAL ? <Folder size={18} /> : <KindIcon kind={drive.access?.kind} size={18} />} caption={drive.access?.kind === ACCESS_LOCAL ? 'A folder of the machine' : `Through the connection ${connection?.name ?? ''}`} main={accessLine}
	sub={drive.access?.kind === ACCESS_LOCAL ? 'it needs no connection' : connection ? `${connectionKindLabelOf(connection.kind)}, as ${connectionAccountOf(connection)}` : 'its connection is no longer there'} title={accessLine}
	onClick={connection && !connection.isLegacy ? () => store.connectionGo(treeIdOf(TREE_CONNECTION, connection.connectionId)) : undefined} actionLabel="Open the connection" />
					<FactTile icon={<Smartphone size={18} />} tone={direct.isOn ? 'success.main' : 'text.secondary'} caption="Direct mode" main={direct.main} sub={direct.sub} title={direct.sub} />
				</FactTileGrid>
				{checkLine ? <Typography variant="body2" color={checkLine.color} sx={{ mt: 1 }}>{checkLine.text}</Typography> : null}
			</Section>
			<Section title="In use, and changes" lead="Whether the access point is in use at all, and whether a page may change its files. A public link never changes anything, whatever is said here.">
				<DriveSettingForm store={store} drive={drive} />
			</Section>
			<Section title="Public links" lead="Whoever holds a link reads its folder without an account, until the link ends or is revoked: the folder alone, or the folders below it too. A link is also issued in the portal Files, on the folder."
				action={<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(offWhy || awayWhy)} disabledWhy={offWhy || (awayWhy ? 'Its agent is away: the folders of the access point cannot be listed to choose one.' : '')} onClick={() => store.linkFolderOpen(drive.driveId)}>Issue a link…</ActionButton>}>
				{isOff ? <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>While the access point is off its links are kept and open nothing: whoever holds one is told the folder is not shared now.</Typography> : null}
				<DriveLinks key={drive.driveId} store={store} drive={drive} sharedUrlGet={sharedUrlGet} />
			</Section>
		</Page>
	);
});

// ------------------------------------------------------------------------ the frame

const ManagePlace = observer(function ManagePlace({ store, sharedUrlGet, onDriveOpen }) {
	const place = store.place;
	let body;
	if (place.kind === PLACE_AGENT) {
		const agent = store.agentShown;
		body = agent ? <ManageAgent store={store} agent={agent} /> : <Page title="No such agent" lead="It is not in your space (any more)." />;
	} else if (place.kind === PLACE_DRIVE) {
		const drive = store.driveShown;
		body = drive ? <ManageDrive store={store} drive={drive} sharedUrlGet={sharedUrlGet} onDriveOpen={onDriveOpen} /> : <Page title="No such file access point" lead="It is not in your space (any more)." />;
	} else if (place.kind === PLACE_CONNECTION) {
		// the connections of the account: the view the portal Files opens too, filling the place
		return <Box className="frm-fill"><ConnectionView model={store.connection} /></Box>;
	} else body = <ManageOverview store={store} sharedUrlGet={sharedUrlGet} />;
	return <Box className="frm-scroll">{body}</Box>;
});

const ManageStatus = observer(function ManageStatus({ store }) {
	const onlineCount = store.agentList.filter((one) => one.isOnline).length;
	return (
		<StatusBar label="The state of the space" cellList={[
			{ id: 'agent', text: `${plural(store.agentList.length, 'agent')}, ${countTextOf(onlineCount)} online`, title: 'The local agents of your account' },
			{ id: 'connection', text: plural(store.connection.shownList.length, 'connection'), title: 'The connections of your account: how its agents reach the disks' },
			{ id: 'drive', text: plural(store.driveList.length, 'file access point'), title: 'The file access points of your account' },
			{ id: 'link', text: plural(store.linkList.length, 'public link'), title: 'The public links of your account, in any state' },
			{ id: 'notice', text: store.notice.text, isGrow: true, tone: store.notice.isError ? 'error' : undefined, title: store.notice.text },
		]} end={(
			<Tooltip title="Ask the service again">
				<IconButton size="small" aria-label="Ask the service again" onClick={() => void store.load({ isQuiet: true })} sx={{ p: 0.25 }}>
					{store.status === 'loading' ? <CircularProgress size={12} /> : <RefreshCw size={12} />}
				</IconButton>
			</Tooltip>
		)} />
	);
});

// access: what stands in the place of the space while there is none to show (why, what to do)
export const ManageView = observer(function ManageView({ store, access = null, barLeading = null, barTrailing = null, sharedUrlGet = () => '', onDriveOpen }) {
	return (
		<ManageShell>
			<Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
				<DeskBar label="Manage">
					{barLeading}
					{barLeading ? <DeskBarDivider /> : null}
					{barLeading ? null : <Typography variant="subtitle2" noWrap>Manage</Typography>}
					{store.busy ? <CircularProgress size={14} sx={{ ml: 1 }} /> : null}
					<DeskBarSpace />
					{barTrailing}
				</DeskBar>
				{access ?? (
					<PanelSplit direction="row" first={<ManageSide store={store} />} second={<ManagePlace store={store} sharedUrlGet={sharedUrlGet} onDriveOpen={onDriveOpen} />}
						sizeOf="first" size={store.sideWidth} onSizeChange={store.sideWidthSet} sizeMin={200} sizeMax={420} otherMin={420} sizeDefault={SIDE_WIDTH_DEFAULT} label="Resize the panel of agents" sx={{ flex: '1 1 auto', minHeight: 0 }} />
				)}
				{access ? null : <ManageStatus store={store} />}
			</Box>
			<ManageDialog store={store} />
			{/* what is asked of a connection from another place than Connections (a new one from the page of an agent) */}
			{store.place.kind === PLACE_CONNECTION ? null : <ConnectionDialogs model={store.connection} />}
		</ManageShell>
	);
});
