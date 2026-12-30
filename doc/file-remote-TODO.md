<!-- What of file-remote is designed or wanted and not built. Take a thing off this list in the change that builds it. Parent: file-remote.md. -->

# Not built yet

## A large file read in parts through the cloud

A file larger than what a call brings is carried to the bucket WHOLE before a page plays it (a job, `bring`): a film of some gigabytes waits for the uplink at home. Wanted: the page asks ranges, and the agent brings the parts a player asks for (a part a key, the first and the last first, so a player that reads the end of a file to find its index starts at once). At home, direct mode already plays a film as far as the player asks.

## A place for what is deleted

`entryDelete` removes for good, and the page says so. Wanted: a setting of a drive (`trash: { isOn, path }`): what is deleted is moved into a folder of the drive, with where it lay, and emptied by its owner. (The earlier implementation had one: `legacy/doc/`.)

## A folder of the agent's machine, asked directly

Direct mode is for `smb` drives. A `local` drive lies on the agent's machine, which a phone has no way to ask; wanted: the agent answers its own network at a door of its own (a ticket of the service, valid a few minutes), so a phone at home reads it without the cloud.

## More of the new kinds of connection

- **nfs**: who asks is the uid and gid of the process of the agent. Wanted: `uid` and `gid` of a connection (a server that squashes root, a share of another owner), and a port that is not 2049.
- **ftp, webdav over tls**: a certificate is not checked (a disk at home signs its own). Wanted: a field that asks it checked, for a server that has a real one.
- **ftp**: implicit tls (port 990), sftp (another protocol: ssh), a symbolic link read as what it points to.
- **webdav**: the size of the disk and what is free (quota properties).
- **direct mode** for another kind than smb (the app asks no ftp, webdav or nfs server itself).

## Small pictures of films, and of more kinds of pictures

`thumbGet` makes a small picture of png, jpeg, gif, webp and bmp. Wanted: a frame of a film (ffmpeg in the image of the agent), heic.

## The app

- A release apk signed with a key of its own (the apk built now is signed with the debug key of the machine that built it), and iOS.
- The portal Manage on the phone (agents are made in a browser today; drives are made, turned off and removed in the app, on Home).
