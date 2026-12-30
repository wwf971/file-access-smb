import { useEffect, useState } from 'react';
import { directHostBuild } from './direct-host.js';
import { directCheckRun } from './direct-check.js';
import { deviceCheckRun } from './device-check.js';

// The screen of a build made to check the engine of the phone (VITE_FILE_REMOTE_START=check;
// ../../../doc/mobile-capacitor.md#checking-direct-mode): the share and the account are typed (or given
// when it is built, for a throwaway share: VITE_FILE_REMOTE_CHECK_ACCESS, a json; such a build runs by
// itself), then every step of direct-check.js (a share asked directly) and of device-check.js (the
// storage of the phone as a drive; with the share, copies between the two; with an address given when
// it is built, VITE_FILE_REMOTE_CHECK_URL, bytes sent to it and taken from it) is run and said, here and
// in the log of the phone ("[direct-check]" lines of `adb logcat`). What it makes is removed at its end.
// With no host typed the share is left out, and the storage of the phone alone is checked.

const FIELD_LIST = [['host', 'Host'], ['port', 'Port'], ['share', 'Share'], ['path', 'Folder in it'], ['user', 'User'], ['password', 'Password'], ['domain', 'Domain']];

function accessGiven(text) {
	try {
		const read = JSON.parse(text || 'null');
		return read && typeof read === 'object' ? read : null;
	} catch {
		return null;
	}
}

export function DirectCheck({ plugin, given = '', urlBase = '' }) {
	const [access, setAccess] = useState(() => ({ host: '', port: 445, share: '', path: '', user: '', password: '', domain: '', ...(accessGiven(given) ?? {}) }));
	const [stepList, setStepList] = useState([]);
	const [state, setState] = useState('idle');

	const run = async () => {
		if (!plugin) { setState('none'); return; }
		setStepList([]);
		setState('running');
		const directHost = directHostBuild({ plugin });
		const onStep = (step) => {
			console.log(`[direct-check] ${JSON.stringify(step)}`);
			setStepList((list) => [...list, step]);
		};
		const share = access.host ? { ...access, port: Number(access.port) || 445 } : null;
		const result = share
			? await directCheckRun({ directHost, access: share, isSaveChecked: true, fileSave: (file) => plugin.fileSave(file), onStep })
			: { stepList: [], failCount: 0 };
		const device = await deviceCheckRun({ directHost, access: share, urlBase, onStep });
		const count = result.stepList.length + device.stepList.length;
		const failCount = result.failCount + device.failCount;
		console.log(`[direct-check] ended: ${count - failCount} of ${count} steps passed`);
		setState(failCount === 0 ? 'passed' : 'failed');
	};

	// the phone's own screen where the storage is allowed; the check is run again by its button after
	const accessAsk = async () => {
		if (!plugin) return;
		const answer = await directHostBuild({ plugin }).deviceHost.accessAsk();
		console.log(`[direct-check] accessAsk answered ${JSON.stringify(answer)}`);
	};

	// a build given its share runs by itself
	useEffect(() => { if (accessGiven(given)) void run(); /* once */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

	return (
		<div className="cap-device-entry file-device-check">
			<div className="cap-device-entry-name">Direct mode and this phone, checked</div>
			<div className="cap-device-entry-says">Everything the app does on a share and on the storage of the phone, done once in folders of its own, which are removed at the end.</div>
			{FIELD_LIST.map(([key, label]) => (
				<label key={key} className="doc-auth-field">
					<span className="doc-auth-field-label">{label}</span>
					<input className="doc-auth-input" type={key === 'password' ? 'password' : 'text'} autoCapitalize="off" autoCorrect="off" value={access[key]} onChange={(event) => setAccess({ ...access, [key]: event.target.value })} />
				</label>
			))}
			<div className="cap-device-entry-button-row">
				<button type="button" className="doc-button" data-primary disabled={state === 'running'} onClick={() => void run()}>{state === 'running' ? 'Checking…' : 'Check'}</button>
				<button type="button" className="doc-button" onClick={() => void accessAsk()}>Allow the storage…</button>
			</div>
			{state === 'none' ? <div className="cap-device-entry-notice" data-error>Direct mode is of the app on a phone: a browser sends no request to a disk.</div> : null}
			<div className="file-device-check-list" data-state={state}>
				{stepList.map((step) => (
					<div key={step.name} className="file-device-check-step" {...(step.isOk ? {} : { 'data-error': true })}>
						<span>{step.isOk ? '✓' : '✗'} {step.name}</span>
						<span className="file-device-check-ms">{step.ms} ms</span>
						{step.detail ? <div className="file-device-check-detail">{step.detail}</div> : null}
					</div>
				))}
				{state === 'passed' || state === 'failed' ? <div className="cap-device-entry-notice" {...(state === 'failed' ? { 'data-error': true } : {})}>{state === 'passed' ? 'Every step passed.' : 'Some steps failed.'}</div> : null}
			</div>
		</div>
	);
}
