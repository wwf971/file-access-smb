// Writes .env.local (ignored by git): where the app finds the backend it works, read from the files the
// deployment itself wrote, so that no tracked file of this repository holds an id of a deployment
// (../doc/mobile-capacitor.md#the-backend).
//
//   node script-build/env-gen.mjs [--aws-oa DIR] [--show]
//
//   VITE_FILE_REMOTE_SUBSYSTEM_URL        the backend service subsystem    {aws_oa}/_doc_page_service/config_gen.yaml
//                                                                          doc_page_service.api_endpoint
//   VITE_FILE_REMOTE_AUTH_REGION          the user pool the app signs in   {aws_oa}/_0_auth_cognito/config_gen.yaml
//   VITE_FILE_REMOTE_AUTH_USER_POOL_ID    at, the app client, and the      auth_provider.{region, userPoolId,
//   VITE_FILE_REMOTE_AUTH_CLIENT_ID       account service beside it        clientId, accountApiUrl}
//   VITE_FILE_REMOTE_AUTH_ACCOUNT_API_URL
//   VITE_FILE_REMOTE_SHARED_URL           the page a public link opens     ../backend_aws/product.0.yaml state.sharedUrl
//                                                                          (there once the product was made)
//
// aws_oa: --aws-oa, else AWS_OA_DIR, else beside this repository. A value given in the environment of
// the build stands before the file (vite reads both). A key found nowhere is left out, and said.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argList = process.argv.slice(2);
const argOf = (flag) => (argList.includes(flag) ? argList[argList.indexOf(flag) + 1] : undefined);
const awsOaDir = path.resolve(argOf('--aws-oa') ?? process.env.AWS_OA_DIR ?? path.join(here, '../../aws_oa'));

// the value of a key inside a top-level block of a yaml file written by a script (two spaces a level,
// plain scalars): enough for the files read here, with no library
function yamlValueGet(file, block, key) {
	let text;
	try {
		text = fs.readFileSync(file, 'utf8');
	} catch {
		return '';
	}
	let isInside = false;
	for (const line of text.split('\n')) {
		if (/^\S/.test(line)) isInside = line.startsWith(`${block}:`);
		else if (isInside) {
			const match = new RegExp(`^  ${key}:\\s*(.*)$`).exec(line);
			if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
		}
	}
	return '';
}

const service = path.join(awsOaDir, '_doc_page_service/config_gen.yaml');
const auth = path.join(awsOaDir, '_0_auth_cognito/config_gen.yaml');
const product = path.join(here, '../backend_aws/product.0.yaml');
const valueByKey = {
	VITE_FILE_REMOTE_SUBSYSTEM_URL: yamlValueGet(service, 'doc_page_service', 'api_endpoint'),
	VITE_FILE_REMOTE_AUTH_REGION: yamlValueGet(auth, 'auth_provider', 'region'),
	VITE_FILE_REMOTE_AUTH_USER_POOL_ID: yamlValueGet(auth, 'auth_provider', 'userPoolId'),
	VITE_FILE_REMOTE_AUTH_CLIENT_ID: yamlValueGet(auth, 'auth_provider', 'clientId'),
	VITE_FILE_REMOTE_AUTH_ACCOUNT_API_URL: yamlValueGet(auth, 'auth_provider', 'accountApiUrl'),
	VITE_FILE_REMOTE_SHARED_URL: yamlValueGet(product, 'state', 'sharedUrl'),
};
const missingList = Object.entries(valueByKey).filter(([, value]) => !value).map(([key]) => key);
const lineList = [
	'# written by script-build/env-gen.mjs from the files of the deployment; ignored by git',
	...Object.entries(valueByKey).filter(([, value]) => value).map(([key, value]) => `${key}=${value}`),
];
if (argList.includes('--show')) console.log(lineList.join('\n'));
else fs.writeFileSync(path.join(here, '.env.local'), `${lineList.join('\n')}\n`);
if (missingList.length > 0) console.error(`not found (read from ${awsOaDir} and ${product}): ${missingList.join(', ')}`);
