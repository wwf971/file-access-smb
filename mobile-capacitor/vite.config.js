import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The portal Files of the package built as a plain web app, which Capacitor puts into an Android app
// (../doc/mobile-capacitor.md). The components are the package's own files, read where they are
// (@file-remote); the sign-in forms and the driver of the backend service subsystem are react-doc's own
// files (@react-doc); what they import by a name is answered here.
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// the package file-remote
const packageDir = path.resolve(here, '../package');
// react-doc: REACT_DOC_DIR, else beside this repository (as the scripts of the package find it)
const reactDocDir = path.resolve(process.env.REACT_DOC_DIR ?? path.resolve(here, '../../react-doc'));
if (!fs.existsSync(path.join(reactDocDir, 'main/frontend/src/lib/doc-client-instance.js'))) {
	throw new Error(`${reactDocDir} is no checkout of react-doc: set REACT_DOC_DIR`);
}
// react-comp-misc as react-doc's frontend has it (a dependency of its own), never through a workspace
// of the machine: REACT_COMP_MISC_DIR, else where react-doc's frontend resolves it
const reactCompMiscDir = fs.realpathSync(process.env.REACT_COMP_MISC_DIR
	?? path.dirname(createRequire(path.join(reactDocDir, 'main/frontend/package.json')).resolve('@wwf971/react-comp-misc/package.json')));
const { kitAliasList, kitDedupeList } = require(path.join(reactCompMiscDir, 'mui', 'vite.cjs'));
// capacitor-common: the general parts of an app on a phone (signing in, the storage of the phone as a
// drive, the editors of a picture and a film, the base styles): CAPACITOR_COMMON_DIR, else beside this
// repository
const commonVite = require(path.join(path.resolve(process.env.CAPACITOR_COMMON_DIR ?? path.resolve(here, '../../capacitor-common')), 'vite.cjs'));
const commonDir = commonVite.commonDirGet(path.resolve(here, '../../capacitor-common'));
const { commonAliasList, commonDedupeList } = commonVite;

export default defineConfig({
	// the files are loaded from the app's own origin, at any path
	base: './',
	plugins: [react()],
	resolve: {
		alias: [
			// the names of react-comp-misc's mobx part the forms draw with, each from its own file (its index
			// brings libraries the app never uses): capacitor-common's host file
			{ find: /^@wwf971\/react-comp-misc$/, replacement: path.join(commonDir, 'src/host/react-comp-misc-host.js') },
			// what a file of the package imports from react-doc, answered without a doc page: capacitor-common's host file
			{ find: /^@wwf971\/react-doc$/, replacement: path.join(commonDir, 'src/host/react-doc-host.jsx') },
			...commonAliasList(commonDir),
			...kitAliasList(reactCompMiscDir),
			{ find: /^@file-remote\//, replacement: `${packageDir}/` },
			{ find: /^@react-doc\//, replacement: `${reactDocDir}/` },
		],
		// the package's files, react-doc's and react-comp-misc's lie outside this folder, where no
		// node_modules of this app is found by walking up: the libraries they import are taken from
		// here, one copy of each (one React, one MobX: hooks and observers work)
		dedupe: [...new Set([...kitDedupeList(reactCompMiscDir), ...commonDedupeList(), 'lucide-react', 'pdfjs-dist'])],
	},
	server: {
		fs: { allow: [here, packageDir, reactDocDir, reactCompMiscDir, commonDir] },
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		chunkSizeWarningLimit: 2500,
		rollupOptions: {
			output: {
				// the worker of pdf.js is a file named .mjs, which the web view of an app is not sure to be handed
				// as a script: it is given the name of one
				assetFileNames: (asset) => (String(asset.names?.[0] ?? asset.name ?? '').endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]'),
			},
		},
	},
});
