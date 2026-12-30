import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The Files UI of the package drawn alone (../doc/files.md#the-bench), and with ?manage=1 the portal Manage:
// the components of comp-mdx/file and comp-mdx/manage read where they are (@file-remote), the kit from a checkout of react-comp-misc (its mui/vite.cjs gives
// the aliases and what is taken once). No doc page is around it: comp-mdx/file imports nothing of
// react-doc, and the one thing the bench takes of it is its driver of a backend service subsystem, to ask
// the one of this machine (?backend=http://127.0.0.1:45281).
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const packageDir = path.resolve(here, '..');
// react-comp-misc: REACT_COMP_MISC_DIR, else where node finds it from here (a workspace of the machine,
// or the bench's own node_modules)
const reactCompMiscDir = fs.realpathSync(process.env.REACT_COMP_MISC_DIR ?? path.dirname(require.resolve('@wwf971/react-comp-misc/package.json')));
// react-doc: REACT_DOC_DIR, else beside this repository's folder (2026/react-doc)
const reactDocDir = path.resolve(process.env.REACT_DOC_DIR ?? path.resolve(packageDir, '../../react-doc'));
const { kitAliasList, kitDedupeList } = require(path.join(reactCompMiscDir, 'mui', 'vite.cjs'));

export default defineConfig({
	base: './',
	plugins: [react()],
	resolve: {
		alias: [
			...kitAliasList(reactCompMiscDir),
			// the portal Manage drawn alone (?manage=1): what it imports of a doc page and of the package
			// public-link is answered by stand-ins (src/manage-standin/)
			{ find: /^@wwf971\/react-doc$/, replacement: path.join(here, 'src/manage-standin/react-doc.js') },
			{ find: /^@react-doc-package\/public-link\/comp-mdx\/link\//, replacement: `${path.join(here, 'src/manage-standin')}/` },
			{ find: /^@file-remote\//, replacement: `${packageDir}/` },
			{ find: /^@react-doc\//, replacement: `${reactDocDir}/` },
		],
		dedupe: [...new Set([...kitDedupeList(reactCompMiscDir), 'lucide-react'])],
	},
	server: { fs: { allow: [packageDir, reactCompMiscDir, reactDocDir, path.resolve(here, '../../../..')] } },
	build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2500 },
});
