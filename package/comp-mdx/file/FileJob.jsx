import { observer } from 'mobx-react-lite';
import { ArrowDownToLine, ArrowUpFromLine, CircleAlert, CircleCheck, Copy, FolderInput, Trash2, X } from 'lucide-react';
import { Button, IconButton, LinearProgress, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { JOB_BRING, JOB_COPY, JOB_DELETE, JOB_MOVE, JOB_TAKE, jobIsEnded } from './file-format.js';
import { jobPartOf, jobSaysOf, jobTitleOf } from './file-words.js';
import { sizeOf } from './file-ui.jsx';

// The jobs (../../doc/files.md#jobs): what takes time, each with how far it is, a way to give it up,
// and what it could not do. Those of this page, and those another device of the account began that still
// run. Drawn in a popover of the bar (a wide frame) or a sheet from the foot (a phone).

const ICON_BY_KIND = { [JOB_BRING]: ArrowDownToLine, [JOB_TAKE]: ArrowUpFromLine, [JOB_COPY]: Copy, [JOB_MOVE]: FolderInput, [JOB_DELETE]: Trash2 };

const JobRow = observer(function JobRow({ store, job }) {
	const Icon = ICON_BY_KIND[job.kind] ?? Copy;
	const part = jobPartOf(job);
	const isEnded = jobIsEnded(job);
	const failList = job.result?.failList ?? [];
	const clashCount = store.canChange(job.driveId) ? store.jobClashListOf(job).length : 0;
	const isAsking = store.isPending(`job:${job.jobId}`);
	return (
		<div className="fr-job" data-state={job.state}>
			<div className="fr-job-line">
				{job.state === 'done' && failList.length === 0 ? <CircleCheck size={16} color="var(--mui-palette-success-main)" />
					: job.state === 'failed' || failList.length ? <CircleAlert size={16} color="var(--mui-palette-error-main)" /> : <Icon size={16} />}
				<span className="fr-job-title" title={jobTitleOf(job)}>{jobTitleOf(job)}</span>
				{isEnded ? (
					<Tooltip title="Take it off the list" disableInteractive><IconButton size="small" aria-label="Take it off the list" onClick={() => store.jobDismiss(job.jobId)}><X size={15} /></IconButton></Tooltip>
				) : (
					<Button size="small" variant="text" disabled={store.isPending(`job:${job.jobId}`)} onClick={() => store.jobCancel(job.jobId)} sx={{ height: 24, minWidth: 0 }}>Cancel</Button>
				)}
			</div>
			{!isEnded ? <LinearProgress variant={part === null ? 'indeterminate' : 'determinate'} value={part === null ? undefined : Math.round(part * 100)} /> : null}
			<div className="fr-job-says">{jobSaysOf(job, sizeOf)}</div>
			{clashCount > 0 ? (
				<div className="fr-job-line">
					<span className="fr-job-says" style={{ flex: '1 1 auto' }}>{clashCount === 1 ? 'Its name is there already:' : `${clashCount} names are there already:`}</span>
					<Button size="small" disabled={isAsking} onClick={() => store.jobAgain(job.jobId, 'rename')} sx={{ height: 24 }} title="Put beside what is there, under a name with a number">Keep both</Button>
					<Button size="small" disabled={isAsking} onClick={() => store.jobAgain(job.jobId, 'replace')} sx={{ height: 24 }} title="What is there is written over: it is kept nowhere">Replace</Button>
				</div>
			) : null}
			{failList.length ? (
				<ul className="fr-job-fail">
					{failList.slice(0, 6).map((fail) => <li key={fail.path}>{fail.path}: {fail.message}</li>)}
					{failList.length > 6 ? <li>and {failList.length - 6} more</li> : null}
				</ul>
			) : null}
		</div>
	);
});

export const JobPanel = observer(function JobPanel({ store }) {
	const jobList = store.jobList;
	const endedCount = jobList.filter(jobIsEnded).length;
	return (
		<div className="fr-job-panel" role="region" aria-label="Jobs">
			<div className="fr-job-head">
				<span>Jobs</span>
				<span className="fr-space" />
				{endedCount > 0 ? <Button size="small" variant="text" onClick={store.jobDismissEnded}>Clear finished</Button> : null}
				<IconButton size="small" aria-label="Close" onClick={() => store.jobPanelSet(false)}><X size={16} /></IconButton>
			</div>
			<div className="fr-job-list">
				{jobList.length === 0 ? <div className="fr-card-empty">Nothing is being copied, moved, deleted or brought.</div> : null}
				{jobList.map((job) => <JobRow key={job.jobId} store={store} job={job} />)}
			</div>
		</div>
	);
});
