import { Capacitor, registerPlugin } from '@capacitor/core';

// The plugin SmbDirect of the app (../android/app/src/main/java/…/smb/SmbDirectPlugin.java), registered
// once; null where there is none: a browser (npm run dev) asks no share and saves by its own download.
let plugin;

export function pluginGet() {
	if (plugin === undefined) plugin = Capacitor.isNativePlatform() ? registerPlugin('SmbDirect') : null;
	return plugin;
}
