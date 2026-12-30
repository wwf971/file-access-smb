// What the portal Manage imports of a doc page by the name @wwf971/react-doc, answered for the bench
// without one: a time as a text with its zone.
const pad = (value) => String(value).padStart(2, '0');

export function timeTextDisplay(date) {
	const offsetMin = -date.getTimezoneOffset();
	const sign = offsetMin < 0 ? '-' : '+';
	const hour = Math.floor(Math.abs(offsetMin) / 60);
	const minute = Math.abs(offsetMin) % 60;
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())} ${sign}${pad(hour)}${minute ? `:${pad(minute)}` : ''}`;
}
