// The direct host of the app (@file-remote/comp-mdx/file/file-source.js#a-direct-host): how the store
// of the portal Files asks a drive of the phone itself, on the network of its disk. Every function is
// one call of the plugin SmbDirect (../../android/app/src/main/java/…/smb/SmbDirectPlugin.java), which
// answers { code, message, data } as the service does.
//
// The source itself (the lists, the texts, the jobs, an upload put at the plugin's own address) and the
// storage of the phone as a drive are capacitor-common's (@capacitor-common/drive/drive-source.js): the
// engine on the phone is its engine of drives. Here is what is file-remote's own: whether a share answers
// (probe), a share opened as a drive of that engine and closed (open, close).
//
//   directHostBuild({ plugin, xhrMake? }) -> { probe, open, close, source, changeListen, deviceHost }
//
// THE STORAGE OF THE PHONE IS A DRIVE OF THE SAME ENGINE (@file-remote/comp-mdx/file/file-host.js:
// deviceHost): the drive "device", there from the start, answered by the very same source. So a copy
// between the phone and a drive that is direct now is ONE entryCopy of this source, and the jobs of both
// have ids that begin with "direct.". deviceHost = { drive, source, accessGet, accessAsk, accessListen }.
//
// Pure of Capacitor: it is handed the plugin, so it is tested with a made-up one (direct-host.test.js).
import { DEVICE_DRIVE_ID, DEVICE_DRIVE_NAME, SOURCE_DIRECT, driveSourceBuild, pathEncode } from '@capacitor-common/drive/drive-source.js';

export { DEVICE_DRIVE_ID, DEVICE_DRIVE_NAME, SOURCE_DIRECT, pathEncode };
const PROBE_TIMEOUT_MS = 1500;

export function directHostBuild({ plugin, xhrMake = () => new XMLHttpRequest() }) {
	const { ask, source, deviceHost, changeListen } = driveSourceBuild({ plugin, xhrMake, kind: SOURCE_DIRECT, deviceName: DEVICE_DRIVE_NAME });
	return {
		source,
		deviceHost,
		// whether the share answers from where the phone is now
		probe: async (direct) => {
			if (!direct || direct.kind !== 'smb' || !direct.host) return false;
			const result = await ask('probe', { host: direct.host, port: Number(direct.port) || 445, timeoutMs: PROBE_TIMEOUT_MS });
			return result.code === 0 && result.data?.isReached === true;
		},
		// access: what directAccessGet unsealed { host, port, share, path, user, password, domain }
		open: (driveId, access) => ask('open', {
			driveId, host: access?.host, port: Number(access?.port) || 445, share: access?.share, path: access?.path ?? '',
			user: access?.user ?? '', password: access?.password ?? '', domain: access?.domain ?? '',
		}),
		close: (driveId) => { void ask('close', { driveId }); },
		// the network of the phone changed (it left home, it came back): said once it has settled
		changeListen,
	};
}
