# file-access-smb

SMB network disk access service that does not require having the SMB disks mounted locally, by directly accessing them. The service can use its built-in login feature or an external `@wwf971/auth-jwt` service.

- backend: Flask + `smbprotocol` (`smbclient`)
- frontend: Vite + React + MobX
- data: PostgreSQL (user-created SMB file access points)

## File Access Point

`File access point` is the key concept of this service. A file access point is a abstraction of file resources on an SMB network disk. it specifies from where, and how files are accessed.

Supported file access point types:

- `smb/external`: direct access to a folder on an SMB network disk
- `smb/internal`: database-managed files stored inside an `smb/external` access point
- `smb/internal/time`: database-managed, time-ordered files whose physical folder placement is hidden from users

`fap` is used as a short name for file access point.

## Documents:

Documents are placed under `/doc/`, including:

- `/doc/workflow.md`
- `/doc/config.md`
- `/doc/backend.md`
- `/doc/api.md`
- `/doc/database.md`
- `/doc/task.md`
- `/doc/file_access_point_smb_external.md`
- `/doc/file_access_point_smb_internal.md`
- `/doc/file_access_point_smb_internal_time.md`
- `/doc/dir_config.md`

## Config

Config about the service itself and config/metadata of existing file access points of different types are mainly database. It is also supported to specify config such as file access points in `/config/config.yaml` and `/config/config.0.yaml`(excluded by `/.gitngnore`), for convenience of testing.

Auth mode is configured under `auth.type`. Use `internal` when this service should run independently. Use `@wwf971/auth-jwt` when several services should share the same sign-in state.

## Dependency

- Frontend components: [github.com/wwf971/react-comp-misc](https://github.com/wwf971/react-comp-misc)