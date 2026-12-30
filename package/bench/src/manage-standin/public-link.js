// The package public-link as the bench of Manage has it: what a link is said to be, no more (its panel and
// its store are the package's own, drawn in a doc page alone).
export const PUBLIC_LINK_STATE_WORD = { active: 'Active', expired: 'Ended', revoked: 'Revoked' };
export const publicLinkTimeMsOf = (time) => Number(time) || 0;
export function publicLinkStateOf(link) {
	if (link?.state === 'revoked') return 'revoked';
	return link?.timeExpireMs && link.timeExpireMs <= Date.now() ? 'expired' : 'active';
}
