import { serviceBackendSubsystem } from '@react-doc/backend_remote/service/comp-mdx/backend/service-backend-subsystem.js';
import { clientInstanceIdGet } from '@react-doc/main/frontend/src/lib/doc-client-instance.js';

// The service layer of a page, as much of it as file-api.js asks (transportAccountBuild,
// transportLinkBuild), with ONE backend: a backend service subsystem that asks for no account (the one of
// this machine: launch-dev file-remote-local, 45281). Its client is react-doc's own driver of the type
// remote-service.subsystem, unchanged.
//
//   instanceOfTemplateEnsure(templateName)                    -> { code, message, data: instance }
//   apiCall(target, api, params, dashboardServiceId, option)  -> { code, message, data }
//   publicCall(serviceId, api, params)                        -> { code, message, data }

const { clientCreate, configProblemGet, publicApiCall } = serviceBackendSubsystem;
const CODE_NOT_FOUND = -3;

async function clientCall(call) {
	try {
		const result = await call();
		if (!result || typeof result.code !== 'number') return { code: -1, message: 'the driver of the backend answered no result', data: null };
		return { code: result.code, message: String(result.message ?? ''), data: result.data ?? null };
	} catch (error) {
		return { code: -1, message: `the driver of the backend failed: ${String(error?.message ?? error)}`, data: null };
	}
}

export function benchServiceStoreCreate(url) {
	const problem = configProblemGet({ url });
	const backend = { id: 'subsystem', type: 'remote-service.subsystem', label: 'The backend service subsystem', config: { url } };
	const client = problem ? null : clientCreate({ backend, clientInstanceIdGet });
	const ask = (call) => (client ? clientCall(() => call(client)) : Promise.resolve({ code: -1, message: problem, data: null }));
	const instanceResolve = (target) => ask((one) => one.instanceResolve(target));
	return {
		url,
		async instanceOfTemplateEnsure(templateName) {
			const resolved = await instanceResolve({ templateName });
			if (resolved.code !== CODE_NOT_FOUND) return resolved;
			const created = await ask((one) => one.instanceCreate({ templateName }));
			if (created.code !== 0) return created;
			return instanceResolve({ templateName });
		},
		apiCall: (target, api, params, dashboardServiceId = '', option = {}) => ask((one) => one.apiCall(target, api, params ?? {}, option.secret ? { secret: option.secret } : {})),
		publicCall: (serviceId, api, params) => clientCall(() => publicApiCall(backend.config, serviceId, api, params ?? {})),
	};
}
