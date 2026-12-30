# SMB Internal Time File Access Point

An `smb/internal/time` file access point is a managed file store for files whose names begin with a formatted time.

It uses:

- one `smb/external` file access point as physical storage
- one folder under that access point as its root
- PostgreSQL as the source of truth for logical file records
- SMB as the source of truth for file bytes

Users work with file ids, names, and time. The physical path is managed by the service and is not part of the public file model.

## File Name

The first 20 characters are the time prefix:

```text
YYYYMMDD_HHMMSScc+HH
YYYYMMDD_HHMMSScc-HH
```

`cc` has 10 millisecond precision. `HH` is the UTC offset in whole hours.

Valid examples:

```text
20260505_12345509+09.png
20250203_19230102+09_xx.zzz
20250203_19230102+09xxxyy.yy
20250203_19230102+09
```

Everything after the time prefix is `nameRest`. It is one opaque string. The service does not require a suffix and does not interpret separators such as `_` or `∣`.

Changing `nameRest` keeps the parsed file time unchanged.

## Access Point Metadata

Database table:

- `smb_internal_time_file_access_point`

Core fields:

- `fileAccessPointId`
- `name`
- `fileAccessPointSmbExternalInfo`
- `pathRoot`
- `metadata`
- `createdAt`
- `updatedAt`

`fileAccessPointSmbExternalInfo` identifies the storage access point by id or case-sensitive name.

`metadata.storageLayout` controls placement of new files:

- `year`: `2026/file`
- `year/month`: `2026/05/file`
- `yearMonth/day`: `202605/05/file`

Changing `storageLayout` does not move existing files. Use the normalize task for that.

The SMB target and `pathRoot` cannot change while active managed files exist. This prevents database records from silently pointing at another storage root.

Deleting an access point removes its database row and per-file table. It does not delete SMB files.

## File Metadata

Each access point has one table:

```text
time_files_{fileAccessPointId}
```

Important fields:

- `fileId`: stable logical id
- `fileName`: `timeText + nameRest`
- `timeText`: original 20-character time prefix
- `timeAt`: parsed absolute time
- `timeAtTimezone`: UTC offset in minutes
- `nameRest`: text after the time prefix
- `filePath`: physical path relative to `pathRoot`
- `fileType`
- `sizeBytes`
- `metadata`
- deletion and audit time fields

Time queries use `(timeAt, fileId)` as the stable order. `fileId` resolves ordering when several files have the same time.

## Normal File Operations

Normal HTTP requests are used for operations expected to finish quickly:

- list files with pagination and optional time range
- query previous and next files around one file
- upload
- download
- replace bytes
- change `nameRest`
- delete

Upload:

```text
parse file name
  -> derive path from storageLayout
  -> create target folder
  -> write SMB bytes
  -> insert database row
```

If database insertion fails after writing a new file, the new SMB file is removed.

Name update:

```text
keep timeText
  -> build fileName from timeText + nameRest
  -> move SMB file in its current folder
  -> update database row
```

The API does not expose `filePath` as an input.

Mutating file operations and maintenance tasks are serialized per access point. This prevents upload, replace, rename, delete, initialize, and normalize from changing the same managed store at the same time.

## Nearby Time Query

`POST /api/fap-smb-internal-time/file/nearby`

Request fields:

- `fileAccessPointId`
- `fileId`
- `previousCount`, default `10`, maximum `100`
- `nextCount`, default `10`, maximum `100`

Response data:

- `current`
- `previousItems`: closest earlier files first
- `nextItems`: closest later files first

## Initialize Task

`POST /api/fap-smb-internal-time/file/initialize`

Initialization scans an existing SMB root recursively and creates database records for files with valid time-prefixed names.

```text
scan folder tree
  -> for each file
      -> parse time prefix
      -> invalid: count and skip
      -> path already recorded: count and skip
      -> otherwise insert file record with discovered relative path
```

Request fields:

- `fileAccessPointId`
- `isDryRun`

Dry run scans and validates without inserting rows.

Initialization does not move files. Different existing layouts can coexist because each discovered relative path is stored in the database.

## Normalize Task

`POST /api/fap-smb-internal-time/file/storage/normalize`

Normalization moves managed files into one configured time folder layout.

Request fields:

- `fileAccessPointId`
- `storageLayout`
- `isDryRun`

```text
load active file records in time order
  -> derive target path
  -> unchanged: continue
  -> dry run: count planned change
  -> execution:
      -> create target folder
      -> move SMB file
      -> update filePath
      -> if database update fails, move SMB file back
```

Initialization and normalization use the unified task model:

- task type `5`: `smbInternalTimeInitialize`
- task type `6`: `smbInternalTimeNormalize`
- task progress and result are stored in `task.taskInfo`
- cancellation is checked while processing files
- task history is visible in the normal task panel
- an undergoing maintenance task is marked failed if the backend restarts before it completes

## API

Access point:

- `GET/POST /api/fap-smb-internal-time/list`
- `POST /api/fap-smb-internal-time/create`
- `POST /api/fap-smb-internal-time/update`
- `POST /api/fap-smb-internal-time/delete`

Files:

- `GET/POST /api/fap-smb-internal-time/file/list`
- `POST /api/fap-smb-internal-time/file/nearby`
- `POST /api/fap-smb-internal-time/file/upload`
- `GET/POST /api/fap-smb-internal-time/file/download`
- `POST /api/fap-smb-internal-time/file/replace`
- `POST /api/fap-smb-internal-time/file/name-rest/update`
- `POST /api/fap-smb-internal-time/file/delete`

Tasks:

- `POST /api/fap-smb-internal-time/file/initialize`
- `POST /api/fap-smb-internal-time/file/storage/normalize`

All JSON responses use:

```json
{
  "code": 0,
  "data": {}
}
```

Failure uses a negative `code` and a `message`.
