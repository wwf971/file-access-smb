# file-access-smb

Browser based file access for SMB network disks.

This project lets users browse, preview, download, upload, and manage files on SMB shares without mounting those shares on the local machine first. The service connects to SMB storage from the backend and exposes a web UI for day to day file operations.

The main concept is a file access point. A file access point describes where files live and how the service should reach them. The current SMB model includes external access points for existing SMB folders, and internal access points for service managed file areas built on top of external SMB storage.

For the detailed SMB access point concept, see [doc/file-access-smb.md](doc/file-access-smb.md).

The implementation uses Flask, smbprotocol, PostgreSQL, Vite, React, and MobX.
