// The names the app's modules import from elsewhere, answered for the tests of this folder, which run in
// node (npm test): as vite.config.js answers them for the build. capacitor-common: CAPACITOR_COMMON_DIR,
// else beside this repository; the package file-remote: ../package.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const commonDir = path.resolve(process.env.CAPACITOR_COMMON_DIR ?? path.resolve(here, '../../capacitor-common'));
const { aliasRegister } = await import(pathToFileURL(path.join(commonDir, 'script/node-alias.mjs')).href);
// the package file-remote, as vite.config.js names it
aliasRegister([['@capacitor-common/', `${commonDir}/src/`], ['@file-remote/', `${path.resolve(here, '../package')}/`]]);
