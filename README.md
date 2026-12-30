# file-remote (the repository file-access-smb)

The files of a network disk at home, or of a folder of a machine there, read and changed from anywhere: in a browser, and in an app on a phone. Nothing at home is opened to the internet: a **local agent** at home asks AWS what to do, and does it.

Start with [doc/file-remote.md](doc/file-remote.md): the concepts (a space, an agent, a connection, a drive (a file access point), a job, a public link, bookmarks, direct mode), what happens when a page asks, and who may what.

| folder | what | document |
| --- | --- | --- |
| `protocol/` | what the provider and the agent agree on: the rows, a task and its signature, the ops of an agent | [doc/file-remote-data.md](doc/file-remote-data.md) |
| `backend_aws/` | the provider on AWS (a provider of the backend service subsystem), its scripts, the product spec | [doc/file-remote-backend.md](doc/file-remote-backend.md) |
| `agent/` | the local agent: its code, its image, the scripts on its machine, the script that sends it there | [doc/file-remote-agent.md](doc/file-remote-agent.md) |
| `package/` | the react-doc package `file-remote`: the portals Files, Manage and Shared | [package/doc/README.md](package/doc/README.md), [package/doc/files.md](package/doc/files.md) |
| `mobile-capacitor/` | the portal Files as an Android app, with sign-in and direct mode | [doc/mobile-capacitor.md](doc/mobile-capacitor.md), [doc/file-remote-direct.md](doc/file-remote-direct.md) |
| `legacy/` | the earlier implementation, file-access-smb: a Flask service on the home server with PostgreSQL, reached through a reverse proxy. Nothing here uses it | [legacy/doc/file-access-smb.md](legacy/doc/file-access-smb.md) |

```sh
launch-dev file-remote-local     # everything in memory, a real agent on a sample folder (45281)
launch-dev file-remote           # the package's page against it (45282)
launch-dev aws-file-remote       # the page of the product against the deployed backend (45283)
launch-dev product file-remote push|make|upgrade
```

Working on it: [AGENTS.md](AGENTS.md).
