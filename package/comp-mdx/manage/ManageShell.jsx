import { useEffect } from 'react';
import { ScopedCssBaseline, ThemeProvider, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { themeOfMode, usePageMode } from '@wwf971/react-comp-misc/mui/theme.js';
import './Manage.css';

// The frame of the portal Manage: the theme of the page's mode (react-comp-misc's Material UI kit),
// the window the portal's own.
export function ManageShell({ children }) {
	const mode = usePageMode();
	useEffect(() => {
		const before = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => { document.body.style.overflow = before; };
	}, []);
	return (
		<ThemeProvider theme={themeOfMode(mode)}>
			<ScopedCssBaseline className="desk-kit not-prose frm">{children}</ScopedCssBaseline>
		</ThemeProvider>
	);
}

// what stands in the place of the space while there is none to show: why, and what to do
export function ManageAccess({ title, says, isError = false, children }) {
	return (
		<div className="frm-wait">
			<Typography variant="subtitle1" color={isError ? 'error' : undefined}>{title}</Typography>
			{says ? <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 520, textAlign: 'center' }}>{says}</Typography> : null}
			{children}
		</div>
	);
}
