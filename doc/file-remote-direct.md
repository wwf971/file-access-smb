<!-- Direct mode of file-remote: a phone on the network of a network disk asks the disk itself by smb requests. When it is on, how it turns itself on and off, how the phone comes by the account of the share (sealed by the agent for a key of the phone), what is asked directly and what never is. Code: /package/comp-mdx/file/file-source.js (the seam), /package/comp-mdx/file/file-direct-seal.js, /agent/agent_direct.py, /mobile-capacitor/src/direct. Parent: file-remote.md. -->

# Direct mode

A drive is normally asked through AWS: the page asks the service, the service asks the agent at home, the agent asks the disk. When the phone is **on the same network as the disk**, that way round is slow for nothing. In direct mode the app asks the share itself, by smb requests, and a film plays as fast as the network at home carries it.

```text
 the cloud way     the app ──► the service ──► the queue ──► the agent ──► the share
 direct mode       the app ───────────────── smb requests ───────────────► the share
```

## When a drive is direct

| | |
| --- | --- |
| the drive | is an `smb` drive (a `local` drive lies on the agent's machine, which a phone has no way to ask; the app asks no ftp, webdav or nfs server itself) |
| the connection | its owner offers it: `isDirectOffered` of the smb connection (on unless turned off) |
| the phone | is the app (`host.kind: device`): a browser sends no smb request |
| the network | the host of the share answers on its smb port from where the phone is now (`directHost.probe`) |
| the switch | direct mode is wanted on this phone (`Direct mode: when the disk is near`, on unless turned off), and not turned off for this drive |

It **turns itself on**: when the app starts, when the network of the phone changes, and when a drive is opened, each smb drive is probed; one that answers is opened directly. It turns itself off when the share stops answering (the phone left home): what was asked is asked again the cloud way, and the person sees no error. A chip beside the name of the drive says which way it is asked (`Direct` / `Cloud`), and a press on it switches.

## The password on its way

The password of a connection stays at its agent. To ask the share itself the phone needs it, once per start of the app:

```text
the app      makes a pair of keys (RSA 2048) that never leaves it          file-direct-seal.js
             directAccessGet({ driveId, publicKey })
the provider checks that the drive is the account's, and asks its agent    OP_DIRECT_ACCESS
the agent    refuses unless the connection offers direct mode              -8 directNotOffered
             seals { host, port, share, path, user, password, domain }:    agent_direct.py
               an AES-256 key sealed for the public key (RSA-OAEP, SHA-256),
               the access sealed under it (AES-GCM)
             answers { sealed: { key, iv, data } }
the app      opens it with its private key, and hands it to its smb client
             (kept in memory: asked again when the app starts again)
```

- **Nothing on the way can read it**: the row of the result, the provider and the subsystem carry the sealed bytes and hold no key that opens them.
- **Only the owner asks it**: the api is the account's; a public link is never given `direct` of a drive, nor this api.
- **An owner who wants no password to leave the agent** turns `isDirectOffered` off for the connection (`connectionSet`): its drives are then asked the cloud way everywhere.
- **Where the share is** (`drive.direct`: host, port, share, path, user, domain, isOffered) is read from the row of the connection, so a phone probes it while the agent is away too. A drive of the version before, which names a place, has it from what its agent says (`state.locationList`), as before.

## What is asked directly

Everything of the files of a direct drive: lists, bytes (pictures, films and sound are played from an address of the phone itself that reads the share as far as the player asks), texts read and written, folders made, renames, copies, moves, deletes, uploads, downloads. A copy or a move between two direct drives is done by the phone (the bytes go through it).

Never direct: what is of the space, not of a disk (bookmarks, public links, the drives themselves), and anything that names a drive that is not direct at the moment (a copy from a direct drive to one asked the cloud way is asked of the agent, which reaches both).

## The seam in code

`package/comp-mdx/file/file-source.js` says the functions of a **source** and of a **direct host**. The store of the portal Files asks every file through `sourceOf(driveId)`: the cloud source, or the direct one for a drive that is direct now. The app hands the direct host in (`host.directHost`); a browser hands `null`.
