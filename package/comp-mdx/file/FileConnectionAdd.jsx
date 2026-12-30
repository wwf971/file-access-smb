import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { CircleAlert, CircleCheck, Eye, EyeOff, Globe, HardDrive, Monitor, Network, Plug, Server } from 'lucide-react';
import { Box, Button, ButtonBase, CircularProgress, IconButton, InputAdornment, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { NumberField } from '@wwf971/react-comp-misc/mui/NumberField.jsx';
import { StepDialog } from '@wwf971/react-comp-misc/mui/StepDialog.jsx';
import { PORT_FTP, PORT_SMB, connectionKindOf } from './file-connection.js';
import { ACCESS_FTP, ACCESS_LOCAL, ACCESS_NFS, ACCESS_SMB, ACCESS_WEBDAV } from './file-format.js';
import './FileDrive.css';

// A new connection, asked one question a step (ConnectionAdd.js): what kind it is (and which agent
// reaches it, where there are several), then its address and its account, with CONNECT NOW: the connection
// is made, its agent connects at once, and what is wrong is said in a sentence before anything goes on.
//
//   connectionAddStepListOf(flow)   the steps: [its kind, its address]. The questionnaire of a file access point
//                                   (FileDrive.jsx) asks the kind right where a new connection is chosen
//                                   (ConnectionKindPick) and goes on with the address
//   ConnectionAddDialog             the same steps alone: New connection… of the view of the connections
//   KindIcon, PasswordField, ConnectionFields   drawn by the page of a connection too (FileConnection.jsx)
//
// The password typed is held by its field alone (the state of a component), handed to the call, and
// forgotten: no store keeps it.

const ICON_BY_KIND = { [ACCESS_SMB]: Network, [ACCESS_FTP]: Server, [ACCESS_WEBDAV]: Globe, [ACCESS_NFS]: HardDrive, [ACCESS_LOCAL]: Monitor };

// the mark of a kind of connection (local: the machine of an agent)
export function KindIcon({ kind, size = 16 }) {
	const Icon = ICON_BY_KIND[kind] ?? Plug;
	return <Icon size={size} aria-hidden="true" />;
}

// a password typed: hidden, with an eye that shows what is being typed. It is never filled with one that
// is kept: none is ever read back
export function PasswordField({ label = 'Password', value, onChange, helperText, placeholder, autoFocus = false, onEnter, error = false, disabled = false }) {
	const [isShown, isShownSet] = useState(false);
	return (
		<TextField label={label} value={value} type={isShown ? 'text' : 'password'} autoComplete="new-password" autoFocus={autoFocus} placeholder={placeholder} helperText={helperText} error={error} disabled={disabled}
			onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && onEnter) { event.preventDefault(); onEnter(); } }}
			slotProps={{
				htmlInput: { spellCheck: false, autoCapitalize: 'off', 'data-password': '' }, inputLabel: placeholder ? { shrink: true } : undefined,
				input: {
					endAdornment: (
						<InputAdornment position="end">
							<Tooltip title={isShown ? 'Hide what is typed' : 'Show what is typed'} disableInteractive>
								<IconButton size="small" edge="end" aria-label={isShown ? 'Hide the password' : 'Show the password'} aria-pressed={isShown} onClick={() => isShownSet(!isShown)}>{isShown ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
							</Tooltip>
						</InputAdornment>
					),
				},
			}} />
	);
}

const fieldProps = { slotProps: { htmlInput: { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off' } } };

// the fields of a connection of its kind, in everyday words: draft (connectionDraftOf), onChange(patch).
// isMore: the few that are rarely needed (the port, the domain, the version) are shown too
export function ConnectionFields({ draft, onChange, isMore = true, isDisabled = false, isAutoFocus = false }) {
	const kind = draft.kind;
	const text = (key, label, extra = {}) => <TextField label={label} value={draft[key]} disabled={isDisabled} onChange={(event) => onChange({ [key]: event.target.value })} {...fieldProps} {...extra} />;
	const port = (usual) => <NumberField label="Port" value={draft.port} onChange={(value) => onChange({ port: value === '' ? usual : Number(value) })} min={1} max={65535} step={1} ariaLabel="The port of the machine" disabled={isDisabled} />;
	if (kind === ACCESS_WEBDAV) {
		return (
			<>
				{text('url', 'Web address of the folder', { autoFocus: isAutoFocus, placeholder: 'https://nas.example/dav/files', helperText: 'Where the folder is, beginning with https:// (or http://). Its access points are that folder, or folders below it' })}
				{text('user', 'Account')}
			</>
		);
	}
	if (kind === ACCESS_NFS) {
		return (
			<>
				{text('host', 'Address of the machine', { autoFocus: isAutoFocus, placeholder: '192.168.1.10' })}
				{text('export', 'Folder it gives out', { placeholder: '/volume1/data', helperText: 'The folder the server exports by NFS, as its settings name it' })}
				{isMore ? (
					<Box>
						<Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>NFS version</Typography>
						<ToggleButtonGroup size="small" exclusive disabled={isDisabled} value={String(draft.version)} onChange={(event, next) => { if (next) onChange({ version: Number(next) }); }} aria-label="NFS version">
							<ToggleButton value="3" sx={{ px: 1.5 }}>3</ToggleButton>
							<ToggleButton value="4" sx={{ px: 1.5 }}>4</ToggleButton>
						</ToggleButtonGroup>
					</Box>
				) : null}
			</>
		);
	}
	const isSmb = kind === ACCESS_SMB;
	return (
		<>
			<Box sx={{ display: 'grid', gridTemplateColumns: isMore ? 'minmax(0, 1fr) 124px' : 'minmax(0, 1fr)', gap: 1.5, alignItems: 'start' }}>
				{text('host', 'Address of the machine', { autoFocus: isAutoFocus, placeholder: '192.168.1.10', helperText: isMore ? undefined : 'Its number on the network, or its name (nas.local)' })}
				{isMore ? port(isSmb ? PORT_SMB : PORT_FTP) : null}
			</Box>
			{text('user', 'Account', isSmb ? {} : { helperText: 'Left empty: the server is asked without an account (anonymous)' })}
			{isMore && isSmb ? text('domain', 'Domain', { helperText: 'Only where the account is of a domain (a Windows network); else left empty' }) : null}
			{isMore && !isSmb ? (
				<Box>
					<Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>Encrypted</Typography>
					<ToggleButtonGroup size="small" exclusive disabled={isDisabled} value={draft.security} onChange={(event, next) => { if (next) onChange({ security: next }); }} aria-label="Whether the connection is encrypted">
						<ToggleButton value="none" sx={{ px: 1.5 }}>No (plain FTP)</ToggleButton>
						<ToggleButton value="tls" sx={{ px: 1.5 }}>Yes (TLS)</ToggleButton>
					</ToggleButtonGroup>
				</Box>
			) : null}
		</>
	);
}

// direct mode of an smb connection: a state with both its sides in sight
export function DirectSwitch({ value, onChange, isDisabled = false, size = 'small' }) {
	return (
		<Tooltip title="Offered: a phone at home may ask this disk itself; the agent hands it the account, sealed for that phone alone. Not offered: the account never leaves the agent" disableInteractive>
			<ToggleButtonGroup size={size} exclusive disabled={isDisabled} value={value ? 'on' : 'off'} onChange={(event, next) => { if (next) onChange(next === 'on'); }} aria-label="Direct mode">
				<ToggleButton value="on" sx={{ px: 1.25 }}>Offered</ToggleButton>
				<ToggleButton value="off" sx={{ px: 1.25 }}>Not offered</ToggleButton>
			</ToggleButtonGroup>
		</Tooltip>
	);
}

// the kind of a new connection (and its agent, where there are several) as tight rows. isSaid: each kind
// says what it is under its name (the step of its own); without it the names alone, one step in (asked
// right under "New connection…" where the questionnaire of an access point chooses what it lies on)
export const ConnectionKindPick = observer(function ConnectionKindPick({ flow, isSaid = false }) {
	const add = flow.value;
	if (!add) return null;
	return (
		<Box className={isSaid ? 'fr-pick' : 'fr-pick fr-pick-inner'} data-kind-pick="">
			{flow.agentList.length > 1 ? (
				<TextField select size="small" label="Reached by" value={add.agentId} onChange={(event) => flow.set({ agentId: event.target.value })} helperText="The agent on the network the storage is on" sx={{ mt: 0.5 }}
					slotProps={{ htmlInput: { 'data-agent-pick': '' } }}>
					{flow.agentList.map((agent) => <MenuItem key={agent.agentId} value={agent.agentId} disabled={!agent.isOnline}>{agent.name}{agent.isOnline ? '' : ' (away)'}</MenuItem>)}
				</TextField>
			) : null}
			<Box role="radiogroup" aria-label="The kind of connection" className="fr-pick">
				{flow.kindOptionList.map((one) => {
					const isChosen = one.kind === add.kind;
					return (
						<ButtonBase key={one.kind} role="radio" aria-checked={isChosen} className="fr-pick-row" data-kind={one.kind} data-chosen={isChosen ? '' : undefined} data-off={one.isDisabled ? '' : undefined} disabled={one.isDisabled}
							onClick={() => flow.set({ kind: one.kind })}>
							<span className="fr-pick-mark" aria-hidden="true" />
							<KindIcon kind={one.kind} size={17} />
							<span className="fr-pick-text">
								<span className="fr-pick-name">{one.label}</span>
								{isSaid ? <span className="fr-pick-sub">{one.says}</span> : null}
								{one.isDisabled && one.why ? <span className="fr-pick-why">{one.why}</span> : null}
							</span>
						</ButtonBase>
					);
				})}
			</Box>
		</Box>
	);
});

// the address and the account, the password, and Connect now with what its agent said
const ConnectionAddressStep = observer(function ConnectionAddressStep({ flow, onUse = null }) {
	const add = flow.value;
	// held here alone: handed to the call, then forgotten
	const [password, passwordSet] = useState('');
	if (!add || !add.kind) return null;
	const about = connectionKindOf(add.kind);
	const check = add.check;
	const isBusy = flow.isBusy;
	const isMade = Boolean(add.made);
	// the password typed before was refused, or never reached the agent: it is typed again
	const isSecretWrong = isMade && check.state === 'ready' && !check.isReached && (check.detail === 'accountRefused' || check.detail === 'secretNeeded');
	const connect = async () => {
		if (flow.why || isBusy) return;
		const typed = password;
		passwordSet('');
		await flow.connect({ password: typed });
	};
	const said = check.state === 'ready' ? (flow.isChanged ? { tone: 'info', text: 'Changed since it was tried: connect again.' } : { tone: check.isReached ? 'success' : 'error', text: check.text }) : null;
	return (
		<>
			<ConnectionFields draft={add.draft} onChange={flow.draftSet} isMore={add.isMore} isAutoFocus />
			{about.hasSecret ? (
				<PasswordField value={password} onChange={passwordSet} onEnter={() => void connect()} error={isSecretWrong && !password}
					placeholder={isMade && !isSecretWrong ? 'Handed to the agent already' : undefined}
					helperText={isSecretWrong ? 'The one typed before was not taken: type it again' : isMade ? 'Typed again only to change it. It is kept at the agent alone: no page and no file holds it' : 'Handed to the agent and kept there alone: it is never shown again'} />
			) : null}
			{add.isMore ? (
				<>
					<TextField label="Name" value={add.draft.name} placeholder={flow.nameDefault} onChange={(event) => flow.draftSet({ name: event.target.value })} helperText="How it is called in your list of connections. Left empty: as shown" slotProps={{ inputLabel: { shrink: true } }} />
					{add.kind === ACCESS_SMB ? (
						<Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
							<Typography variant="body2" sx={{ flex: '1 1 180px', minWidth: 0 }}>Direct mode: a phone at home asks the disk itself</Typography>
							<DirectSwitch value={add.draft.isDirectOffered} onChange={(isDirectOffered) => flow.draftSet({ isDirectOffered })} />
						</Box>
					) : null}
				</>
			) : (
				<Box><Button size="small" variant="text" onClick={() => flow.set({ isMore: true })} sx={{ ml: -0.75 }}>More: {add.kind === ACCESS_SMB ? 'the port, a domain, its name, direct mode' : add.kind === ACCESS_FTP ? 'the port, encryption, its name' : add.kind === ACCESS_NFS ? 'the version, its name' : 'its name'}…</Button></Box>
			)}
			{/* the same address as the same account is a connection already: an access point of another folder lies on it */}
			{flow.sameConnection ? (
				<Box className="fr-same" role="status" data-same="">
					<span>You have a connection to this address as this account already: <b>{flow.sameConnection.name}</b>. Any number of file access points lie on one connection.</span>
					{onUse ? <Button size="small" variant="outlined" onClick={() => onUse(flow.sameConnection)} sx={{ flex: 'none' }}>Use it</Button> : null}
				</Box>
			) : null}
			<Box className="fr-connect">
				<Tooltip title={flow.why} disableInteractive>
					<span>
						<Button variant={flow.isReached ? 'outlined' : 'contained'} disabled={Boolean(flow.why) || isBusy} startIcon={isBusy ? <CircularProgress size={13} color="inherit" /> : <Plug size={15} />} onClick={() => void connect()} data-connect="">
							{isMade ? 'Connect again' : 'Connect now'}
						</Button>
					</span>
				</Tooltip>
				<span className="fr-connect-said" data-tone={said?.tone} role={said?.tone === 'error' ? 'alert' : 'status'} data-connect-said="">
					{isBusy ? `${flow.agent?.name ?? 'The agent'} is connecting…` : said ? (
						<>{said.tone === 'success' ? <CircleCheck size={15} aria-hidden="true" /> : said.tone === 'error' ? <CircleAlert size={15} aria-hidden="true" /> : null}<span>{said.text}</span></>
					) : flow.why || `${flow.agent?.name ?? 'The agent'} connects at once, and says here what it found.`}
				</span>
			</Box>
		</>
	);
});

// the steps of a new connection: [{ id, label, title, lead, body, isReady, why }]. isReachWanted: the next
// step builds on it (an access point), so it goes on only once its agent reached it
// onUse(connection): given: a connection there is already to the same address is offered in its place
export function connectionAddStepListOf(flow, { isReachWanted = true, onUse = null } = {}) {
	const add = flow.value;
	if (!add) return [];
	const kindChosen = flow.kindOptionList.find((one) => one.kind === add.kind);
	const about = connectionKindOf(add.kind);
	const isAddressReady = isReachWanted ? flow.isReached : Boolean(add.made) && !flow.isChanged && !flow.isBusy;
	const addressWhy = flow.why || (flow.isBusy ? 'Its agent is connecting.' : !add.made || flow.isChanged ? 'Press Connect now: the connection is made, and tried at once.' : 'It was not reached: see why, put it right, and connect again.');
	return [
		{
			id: 'kind', label: 'Kind', title: flow.agentList.length > 1 ? 'What kind of connection, and which agent reaches it?' : 'What kind of connection is it?',
			lead: 'A connection is how your agent at home reaches a storage: its address and its account. It is made once; any number of file access points lie on it.',
			body: <ConnectionKindPick flow={flow} isSaid />,
			isReady: Boolean(add.agentId && kindChosen && !kindChosen.isDisabled), why: !add.agentId ? 'Choose the agent that reaches it.' : 'Choose what kind of connection it is.',
		},
		{
			id: 'address', label: 'Address', title: about ? (about.hasSecret ? `${about.label}: where it is, and the account` : `${about.label}: where it is`) : 'Where it is',
			lead: about?.hasSecret ? 'As you would type them on a computer of the same network.' : 'As the settings of the server name it.',
			body: <ConnectionAddressStep flow={flow} onUse={onUse} />,
			isReady: isAddressReady, why: addressWhy,
		},
	];
}

// New connection… alone: its steps, ending with the connection made
export const ConnectionAddDialog = observer(function ConnectionAddDialog({ flow, onClose }) {
	const add = flow.value;
	if (!add) return null;
	const stepList = connectionAddStepListOf(flow, { isReachWanted: false });
	return (
		<StepDialog title="New connection" stepList={stepList} finishLabel={flow.isReached || !add.made ? 'Done' : 'Keep it as it is'} onFinish={() => flow.finish()} onClose={onClose ?? flow.close} width="sm" />
	);
});
