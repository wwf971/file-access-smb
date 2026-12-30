import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@capacitor-common/style/device-base.css';
import '@capacitor-common/style/react-doc-shared.css';
import '@capacitor-common/style/device.css';
import './device.css';

// the theme of the phone: react-doc's shared classes and the kit of the package are dark under .dark
// (as the theme of a doc page sets it); here it follows the phone
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const themeSet = () => document.documentElement.classList.toggle('dark', darkQuery.matches);
themeSet();
darkQuery.addEventListener('change', themeSet);

const root = createRoot(document.getElementById('root'));
// a build made to check direct mode is that check alone (VITE_FILE_REMOTE_START=check:
// ../doc/mobile-capacitor.md#checking-direct-mode); every other build is the app. The condition is
// known when the app is built, so each build carries only its own half
if (import.meta.env.VITE_FILE_REMOTE_START === 'check') {
	Promise.all([import('./direct/DirectCheck.jsx'), import('./device-plugin.js')]).then(([{ DirectCheck }, { pluginGet }]) => {
		root.render(createElement('div', { className: 'cap-device' }, createElement(DirectCheck, { plugin: pluginGet(), given: import.meta.env.VITE_FILE_REMOTE_CHECK_ACCESS ?? '', urlBase: import.meta.env.VITE_FILE_REMOTE_CHECK_URL ?? '' })));
	});
} else {
	import('./FileDevice.jsx').then(({ FileDevice }) => { root.render(createElement(FileDevice)); });
}
