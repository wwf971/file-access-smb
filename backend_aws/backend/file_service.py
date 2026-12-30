# file-remote as a backend service: a service script of the service layer of react-doc
# (service_define.py: Service, @api), run as a provider of the backend service subsystem of
# the deployment (@aws_oa/_doc_page_service) behind the frame of
# @aws_oa/aws_utils/service_provider_util.py.
#
# AN INSTANCE IS A SPACE: everything one account has here, its agents, its drives, its
# bookmarks and its public links. an account holds one (expose.instance.mode single).
#
# the script holds no logic: every api makes the Space of the instance of the event
# (file_space.py: START READING THERE) and asks it. the apis, their parameters and what they
# answer: @doc/file-remote-data.md#the-apis-of-the-template-file-remote.
#
# what the script is handed (context.resource; lambda_function.py, ../file_store_local.py):
#   table, bucket   the Table and the Bucket of file_cloud.py
#   platform        the queue of an agent, the credential of an agent, where the table and the bucket are
#   config          the limits, the waits, where an agent asks agentConnect (config_gen.service_config_build)

from file_protocol import ACCESS_LOCAL, CONNECTION_FIELD_LIST, CONNECTION_KIND_LIST, ON_EXIST_LIST, OP_MANAGE_LIST, SORT_LIST
from file_space import LINK_API_LIST, PERMISSION_DEEP, PERMISSION_READ, Space, SpaceError, space_all_remove
from public_link_util import LinkRefusal
from service_define import Service, ServiceError, api, param, returns

TEMPLATE_NAME = "file-remote"

DRIVE_ID = param("driveId", "string", "the drive")
PATH = param("path", "string", "a path of the drive: its names joined by /, empty for the drive itself", default="")
PATH_LIST = param("pathList", "array", "paths of the drive")
ACCESS_SAYS = f"how the agent reaches it: {{ kind: {' | '.join(CONNECTION_KIND_LIST)}, connectionId, share (smb), path }} (a folder reached through a connection of the space; smb: of one of its shares) or {{ kind: {ACCESS_LOCAL}, path }} (a folder of the machine of the agent). the version before: {{ kind: smb, location, share, path }} (a place named by its name) is still taken"
CONNECTION_ID = param("connectionId", "string", "the connection")
# the fields of a connection, each of some kinds (file_protocol.CONNECTION_FIELD_BY_KIND): absent, the default or what it was
CONNECTION_FIELD_PARAM_LIST = [
    param("host", "string", "smb, ftp, nfs: the name or the address of the server", default=None),
    param("port", "integer", "smb (445), ftp (21): its port", default=None),
    param("user", "string", "smb, ftp, webdav: the account; empty: none (a guest, anonymous)", default=None),
    param("domain", "string", "smb: the domain of the account", default=None),
    param("security", "string", "ftp: none | tls (explicit tls)", default=None),
    param("url", "string", "webdav: the address of the folder that is its root (http:// or https://)", default=None),
    param("export", "string", "nfs: the folder the server exports", default=None),
    param("version", "integer", "nfs: 3 | 4 (3 when absent)", default=None),
]
CONNECTION_SAYS = "{ connection, isAgentTold, agentMessage }: connection is its row with state { state: ready | secretNeeded | unreached | unknown | notSupported, message, timeMs } and hasSecret"


def field_get(found):
    """the fields of a connection among the parameters of a call."""
    return {key: found.get(key) for key in CONNECTION_FIELD_LIST}
ON_EXIST = param("onExist", "string", f"what is done where a name is taken: {' | '.join(ON_EXIST_LIST)} (refuse when absent)", default=None)


def refusal_pass(method):
    """a refusal of the space or of the link book is a refusal of the api, unchanged."""

    def wrapped(self, *args, **kwargs):
        try:
            return method(self, *args, **kwargs)
        except (SpaceError, LinkRefusal) as error:
            raise ServiceError(error.code, error.message, error.data)

    wrapped.__name__ = method.__name__
    wrapped.__doc__ = method.__doc__
    return wrapped


def space_make(resource, service_id, owner_id="", time_ms=None, time_text=None):
    # timeMsGet: the clock of who is away and of when a link ends, where a test sets its own
    return Space(resource["table"], resource["bucket"], resource["platform"], resource["config"], service_id, owner_id, time_ms, time_text, time_ms_get=resource.get("timeMsGet"))


class FileService(Service):
    expose = {
        "meta": {
            "label": "File Remote",
            "description": "The files of network disks and of machines at home, read and changed from anywhere: local agents that ask the disks, and the drives each reaches. Nothing of a drive is kept here: every list, every byte and every change is asked of its agent. One instance is the space of an account: its agents, its drives, its bookmarks and its public links.",
            "author": "file-remote", "version": "1.0.0", "tagList": ["file", "smb", "network disk", "agent"],
        },
        "instance": {"mode": "single", "label": "Space"},
        "lifecycle": {"hookTimeoutSecond": 25},
    }

    # ================================================================ pieces

    @property
    def space(self):
        context = self.context
        return space_make(context.resource, context.service_id, context.owner["userId"], context.time_ms, context.time_text)

    # ================================================================= hooks

    @refusal_pass
    def on_create(self):
        self.space.create(self.context.name or "")

    @refusal_pass
    def on_destroy(self):
        """everything of the space: the queues of its agents, its drives, its bookmarks, its links. nothing at home is touched."""
        self.space.remove()

    @staticmethod
    def clear_all(resource):
        """everything the service keeps, of every space (its template is being terminated)."""
        return {"removedCount": space_all_remove(resource["table"], resource["bucket"], resource["platform"], resource["config"])}

    def health(self):
        try:
            found = self.space.space_get()
        except SpaceError as error:
            return {"health": "unhealthy", "message": error.message, "resourceList": []}
        agent_away_list = [agent["name"] for agent in found["agentList"] if not agent["isOnline"]]
        return {
            "health": "degraded" if agent_away_list else "healthy",
            "message": f"away: {', '.join(agent_away_list)}" if agent_away_list else "",
            "resourceList": [
                {"kind": "agent", "label": agent["name"], "state": "online" if agent["isOnline"] else "away", "timeSince": self.context.time_text(agent["timeSeenMs"]), "note": ""}
                for agent in found["agentList"]
            ] + [
                {"kind": "connection", "label": connection["name"], "state": connection["state"]["state"], "timeSince": "", "note": connection["kind"]}
                for connection in found["connectionList"]
            ] + [
                {"kind": "drive", "label": drive["name"], "state": drive["state"]["state"], "timeSince": "", "note": "turned off" if drive["setting"].get("isDisabled") else "editable" if drive["isEditable"] else "read only"}
                for drive in found["driveList"]
            ],
        }

    # ============================================================== the space

    @api(kind="query", description="the space: its agents (with what each last said of itself, and whether it is online), its connections (how an agent reaches a storage, with what its agent last said of each) and the virtual folders they lie in, and its drives (how each is reached, whether it is editable, whether a phone at home may ask it directly)",
         result=returns("object", "{ agentList: [Agent], driveList: [Drive], connectionList: [Connection], connectionFolderList: [path], limit, timeMs }"))
    @refusal_pass
    def spaceGet(self):
        return self.space.space_get()

    # ================================================================= agents

    @api(kind="command", description="an agent made: its id, its secret, its queue. the join token is what it is installed with on its machine",
         params=[param("name", "string", "what it is called (the machine it runs on)")], result=returns("object", "{ agent, joinToken }"))
    @refusal_pass
    def agentCreate(self, name):
        return self.space.agent_create(name)

    @api(kind="command", description="an agent renamed", params=[param("agentId", "string", "the agent"), param("name", "string", "its new name")], result=returns("object", "{ agent }"))
    @refusal_pass
    def agentSet(self, agentId, name):
        return self.space.agent_set(agentId, name)

    @api(kind="query", description="the join token of an agent, read again (to install it on another machine)",
         params=[param("agentId", "string", "the agent")], result=returns("object", "{ joinToken }"))
    @refusal_pass
    def agentJoinTokenGet(self, agentId):
        return self.space.agent_join_token_get(agentId)

    @api(kind="command", description="an agent removed, with its queue: whether it still runs or not. refused while a drive is bound to it",
         params=[param("agentId", "string", "the agent")], result=returns("object", "{}"))
    @refusal_pass
    def agentRemove(self, agentId):
        return self.space.agent_remove(agentId)

    @api(kind="command", description=f"a management op asked of an agent and waited for: {', '.join(OP_MANAGE_LIST)}. a password goes in secret of the call (or in params): it reaches the agent and is kept in no row. locationList, locationSet and locationRemove are of the version before (a place is an smb connection named by its name): answered still, connections are made with connectionCreate",
         params=[param("agentId", "string", "the agent"), param("op", "string", "the op"), param("params", "object", "its parameters", default=None)],
         result=returns("object", "what the agent answered"))
    @refusal_pass
    def agentCall(self, agentId, op, params=None):
        return self.space.agent_call(agentId, op, params, self.context.secret)

    # ============================================================ connections

    @api(kind="command", description=f"a connection made: how an agent reaches a storage ({', '.join(CONNECTION_KIND_LIST)}), with the fields of its kind. THE PASSWORD OF ITS ACCOUNT GOES IN secret OF THE CALL ({{ password }}), never in params: it reaches the agent and is kept by it alone, in no row. isAgentTold false: the agent was away; it takes the connection up when it connects, without the password (state secretNeeded: typed again with connectionSet)",
         params=[param("agentId", "string", "the agent that reaches it"), param("name", "string", "what it is called (1 to 64 characters)"), param("kind", "string", " | ".join(CONNECTION_KIND_LIST)),
                 param("folder", "string", "the virtual folder it lies in: '' or names joined by /, 5 deep at most", default=None)] + CONNECTION_FIELD_PARAM_LIST
         + [param("isDirectOffered", "boolean", "smb: a phone on its network may ask the share itself (true when absent)", default=None)],
         result=returns("object", CONNECTION_SAYS))
    @refusal_pass
    def connectionCreate(self, agentId, name, kind, folder=None, host=None, port=None, user=None, domain=None, security=None, url=None, export=None, version=None, isDirectOffered=None):
        return self.space.connection_create(agentId, name, kind, folder, field_get(locals()), isDirectOffered, self.context.secret)

    @api(kind="command", description="a connection changed: its name, its folder, fields of its kind, whether it offers direct mode; what is absent stays. with secret { password } of the call: its password replaced. kind and agentId are not changed (said, they must be what they are): another connection is made",
         params=[CONNECTION_ID, param("name", "string", "its new name", default=None), param("folder", "string", "the virtual folder it lies in from now", default=None)] + CONNECTION_FIELD_PARAM_LIST
         + [param("isDirectOffered", "boolean", "smb: whether a phone may ask the share itself", default=None),
            param("kind", "string", "its kind, unchanged", default=None), param("agentId", "string", "its agent, unchanged", default=None)],
         result=returns("object", CONNECTION_SAYS))
    @refusal_pass
    def connectionSet(self, connectionId, name=None, folder=None, host=None, port=None, user=None, domain=None, security=None, url=None, export=None, version=None, isDirectOffered=None, kind=None, agentId=None):
        return self.space.connection_set(connectionId, name, folder, field_get(locals()), isDirectOffered, self.context.secret, kind, agentId)

    @api(kind="command", description="a connection removed. refused while a file access point (a drive) names it (-8 connectionInUse, data.driveList), unless isDeep: its drives and their public links go with it. nothing on a disk is touched",
         params=[CONNECTION_ID, param("isDeep", "boolean", "its drives go with it", default=False)], result=returns("object", "{}"))
    @refusal_pass
    def connectionRemove(self, connectionId, isDeep=False):
        return self.space.connection_remove(connectionId, bool(isDeep))

    @api(kind="query", description="the server of a connection asked by its agent now: whether it answers and takes the account. detail: '' | secretNeeded | accountRefused | hostUnreached | notSupported | rootMissing | securityRefused | failed. smb: shareList, the shares the account sees",
         params=[CONNECTION_ID], result=returns("object", "{ isReached, message, detail, shareList?: [{ name }] }"))
    @refusal_pass
    def connectionCheck(self, connectionId):
        return self.space.connection_check(connectionId)

    @api(kind="query", description="the folders and files of one folder of a connection, before a file access point is made of it (smb: share names the share looked into)",
         params=[CONNECTION_ID, param("share", "string", "smb: the share", default=None), PATH], result=returns("object", "{ entryList: [{ name, isDir }], path, isMore }"))
    @refusal_pass
    def connectionLook(self, connectionId, share=None, path=""):
        return self.space.connection_look(connectionId, share, path)

    @api(kind="command", description="the virtual folders of connections made by hand, written whole (a folder also exists while a connection lies in it)",
         params=[param("folderList", "array", "their paths: names joined by /, 5 deep at most")], result=returns("object", "{ folderList }"))
    @refusal_pass
    def connectionFolderSet(self, folderList):
        return self.space.connection_folder_set(folderList)

    @api(kind="command", description="the network places of the version before taken up as connections, for every agent that says its connections: each gets its row, and each drive that named a place names the connection. done by spaceGet too; asked again it finds nothing to do. isDryRun: only what it would do",
         params=[param("isDryRun", "boolean", "nothing is written", default=False)],
         result=returns("object", "{ connectionList, driveList: [{ driveId, name, location, connectionId }], skippedList: [{ driveId, name, location, why }], isDryRun }"))
    @refusal_pass
    def connectionMigrate(self, isDryRun=False):
        return self.space.connection_migrate(bool(isDryRun))

    # ================================================================= drives

    @api(kind="command", description="a drive (a file access point) made: a root folder reached through an agent. read only unless setting.isEditable; in use unless setting.isDisabled. isAgentTold false: the agent was away, and takes the drive up at its next connect",
         params=[param("name", "string", "what it is called"), param("access", "object", ACCESS_SAYS),
                 param("agentId", "string", "the agent that reaches it; absent for an access that names a connection: the agent of the connection", default=None),
                 param("setting", "object", "a patch of the setting of a new drive: { isEditable, isDisabled }", default=None)],
         result=returns("object", "{ drive, isAgentTold, agentMessage }"))
    @refusal_pass
    def driveCreate(self, name, access, agentId=None, setting=None):
        return self.space.drive_create(name, agentId, access, setting)

    @api(kind="command", description="a drive changed: its name, its setting (a patch: isEditable; isDisabled: turned off, it is kept and listed, and every api that reads it, changes it or asks its agent for it, and every public link of it, is refused -8 driveDisabled until it is turned on again), how it is reached (access), which agent reaches it (agentId). what is absent stays. it works on a drive that is turned off",
         params=[DRIVE_ID, param("name", "string", "its new name", default=None), param("setting", "object", "a patch of its setting", default=None),
                 param("access", "object", ACCESS_SAYS, default=None), param("agentId", "string", "the agent that reaches it from now", default=None)],
         result=returns("object", "{ drive, isAgentTold, agentMessage }"))
    @refusal_pass
    def driveSet(self, driveId, name=None, setting=None, access=None, agentId=None):
        return self.space.drive_set(driveId, name, setting, access, agentId)

    @api(kind="command", description="a drive removed, with its public links, whether it is in use or turned off. nothing on the disk is touched", params=[DRIVE_ID], result=returns("object", "{}"))
    @refusal_pass
    def driveRemove(self, driveId):
        return self.space.drive_remove(driveId)

    @api(kind="query", description="the folder of a drive looked at by its agent now: whether it is reached, and whether the agent may write there",
         params=[DRIVE_ID], result=returns("object", "{ isReached, message, isWritable }"))
    @refusal_pass
    def driveCheck(self, driveId):
        return self.space.drive_check(driveId)

    # ================================================================ reading

    @api(kind="query", description=f"what a folder of a drive holds, asked of its agent: folders first, then by sort ({' | '.join(SORT_LIST)}); a page at a time (cursor). names that begin with a dot and what a disk keeps for itself are left out unless isHiddenShown",
         params=[DRIVE_ID, PATH, param("cursor", "string", "where the page before ended; absent: from the start", default=None),
                 param("limit", "integer", "how many at most (1000 when absent)", default=None), param("sort", "string", "name | time | size | kind", default=None),
                 param("isReverse", "boolean", "the order turned", default=False), param("isHiddenShown", "boolean", "hidden names too", default=False)],
         result=returns("object", "{ entryList: [Entry], cursor, total, path }"))
    @refusal_pass
    def dirList(self, driveId, path="", cursor=None, limit=None, sort=None, isReverse=False, isHiddenShown=False):
        return self.space.dir_list(driveId, path, cursor, limit, sort, bool(isReverse), bool(isHiddenShown))

    @api(kind="query", description="a file or a folder of a drive", params=[DRIVE_ID, PATH], result=returns("object", "{ entry }"))
    @refusal_pass
    def entryGet(self, driveId, path=""):
        return self.space.entry_get(driveId, path)

    @api(kind="query", description="how many things each folder named holds (40 folders of one folder at most; -1: not read)",
         params=[DRIVE_ID, PATH, param("nameList", "array", "the names of folders in the folder")], result=returns("object", "{ countByName }"))
    @refusal_pass
    def dirCount(self, driveId, path="", nameList=None):
        return self.space.dir_count(driveId, path, nameList)

    @api(kind="query", description="an address a page reads the bytes of each file from (url to show it, downloadUrl to save it), valid a while. the agent uploads them: a small file within the call; a large one as a job (bring), whose result carries the addresses. 20 paths at most",
         params=[DRIVE_ID, PATH_LIST, param("isRefreshed", "boolean", "uploaded again whatever the bucket holds", default=False)],
         result=returns("object", "{ byPath: { path: { url, downloadUrl, expireMs, size, mtimeMs, name } | { jobId, size } | { code, message, data } } }"))
    @refusal_pass
    def fileUrlGet(self, driveId, pathList, isRefreshed=False):
        return self.space.file_url_get(driveId, pathList, bool(isRefreshed))

    @api(kind="query", description="a small jpeg of each picture, made by the agent; 24 paths at most",
         params=[DRIVE_ID, PATH_LIST, param("px", "integer", "its longer side (256 when absent, 512 at most)", default=None)],
         result=returns("object", "{ byPath: { path: { url, expireMs } | { code, message } } }"))
    @refusal_pass
    def thumbGet(self, driveId, pathList, px=None):
        return self.space.thumb_get(driveId, pathList, px)

    @api(kind="query", description="a file as text (UTF-8, UTF-16 with its mark, or an older encoding of Chinese or Japanese), up to text.size_max. -8 notText, -10 textSizeMax",
         params=[DRIVE_ID, PATH], result=returns("object", "{ text, entry, encoding, isBomKept, lineEnding }"))
    @refusal_pass
    def textGet(self, driveId, path):
        return self.space.text_get(driveId, path)

    @api(kind="query", description="the names below a folder that hold a text, any case: the agent walks the folders for a few seconds (isPartial: it stopped before all were read)",
         params=[DRIVE_ID, PATH, param("query", "string", "what is looked for"), param("limit", "integer", "how many hits at most (100 when absent)", default=None)],
         result=returns("object", "{ hitList: [{ path, entry }], isMore, isPartial }"))
    @refusal_pass
    def fileSearch(self, driveId, query, path="", limit=None):
        return self.space.file_search(driveId, path, query, limit)

    # =============================================================== changing

    @api(kind="command", description="a folder made in a drive that is editable, with the folders above it that are missing. -8 targetExists",
         params=[DRIVE_ID, param("path", "string", "its path in the drive")], result=returns("object", "{ entry }"))
    @refusal_pass
    def folderCreate(self, driveId, path):
        return self.space.folder_create(driveId, path)

    @api(kind="command", description="a file written whole as text by the agent of its drive, which must be editable. base: { mtimeMs, size } of the file as the page read it; another file on the disk is refused (-2 fileChanged, data.entry) unless isForced. isNew: refused when something is there (-8 targetExists)",
         params=[DRIVE_ID, param("path", "string", "its path in the drive"), param("text", "string", "the whole text"),
                 param("base", "object", "{ mtimeMs, size } of the file as it was read", default=None), param("isForced", "boolean", "written over a file that changed since", default=False),
                 param("isNew", "boolean", "a new file: refused when something is there", default=False)],
         result=returns("object", "{ entry }"))
    @refusal_pass
    def textWrite(self, driveId, path, text, base=None, isForced=False, isNew=False):
        return self.space.text_write(driveId, path, text, base, bool(isForced), bool(isNew))

    @api(kind="command", description="a file or a folder renamed where it lies. -8 targetExists",
         params=[DRIVE_ID, param("path", "string", "its path in the drive"), param("nameNew", "string", "its new name")], result=returns("object", "{ entry, path }"))
    @refusal_pass
    def entryRename(self, driveId, path, nameNew):
        return self.space.entry_rename(driveId, path, nameNew)

    @api(kind="command", description="things copied (or moved: isMove) into a folder by the agent that reaches every drive named: a job, answered at once (jobGet says how far it is)",
         params=[param("itemList", "array", "[{ driveId, path }]: what is copied"), param("to", "object", "{ driveId, path }: the folder it goes into"),
                 param("isMove", "boolean", "moved, not copied", default=False), ON_EXIST],
         result=returns("object", "{ jobId }"))
    @refusal_pass
    def entryCopy(self, itemList, to, isMove=False, onExist=None):
        return self.space.entry_copy(itemList, to, bool(isMove), onExist)

    @api(kind="command", description="files and folders deleted, a folder with everything in it: a job. nothing is kept",
         params=[DRIVE_ID, PATH_LIST], result=returns("object", "{ jobId }"))
    @refusal_pass
    def entryDelete(self, driveId, pathList):
        return self.space.entry_delete(driveId, pathList)

    @api(kind="command", description="an upload begun: an address the page puts the bytes of one file at (method and headers as answered). then uploadEnd",
         params=[DRIVE_ID, PATH, param("name", "string", "the name of the file"), param("size", "integer", "how many bytes it has")],
         result=returns("object", "{ uploadId, url, method, headerByName }"))
    @refusal_pass
    def uploadBegin(self, driveId, name, size, path=""):
        return self.space.upload_begin(driveId, path, name, size)

    @api(kind="command", description="the bytes of an upload are at their address: the agent takes them to the drive, a job (take)",
         params=[DRIVE_ID, param("uploadId", "string", "the upload, as uploadBegin answered it"), ON_EXIST], result=returns("object", "{ jobId }"))
    @refusal_pass
    def uploadEnd(self, driveId, uploadId, onExist=None):
        return self.space.upload_end(driveId, uploadId, onExist)

    # =================================================================== jobs

    @api(kind="query", description="jobs by their ids, as their agents last wrote them (a job that is none is left out). a file brought: its result carries the addresses of its bytes",
         params=[param("jobIdList", "array", "the ids, 50 at most")], result=returns("object", "{ jobList: [Job] }"))
    @refusal_pass
    def jobGet(self, jobIdList):
        return self.space.job_get(jobIdList)

    @api(kind="query", description="the jobs of the last day, the newest first", result=returns("object", "{ jobList: [Job] }"))
    @refusal_pass
    def jobList(self):
        return self.space.job_list()

    @api(kind="command", description="a job asked to stop: heard between two files, and between two parts of a large one",
         params=[param("jobId", "string", "the job")], result=returns("object", "{}"))
    @refusal_pass
    def jobCancel(self, jobId):
        return self.space.job_cancel(jobId)

    # ============================================================== bookmarks

    @api(kind="query", description="the bookmarks of the account: places (a drive and a path) and the folders they are gathered in", result=returns("object", "{ itemList: [Bookmark], version }"))
    @refusal_pass
    def bookmarkGet(self):
        return self.space.bookmark_get()

    @api(kind="command", description="the bookmarks written whole. versionBase: the version they were read at; another one is refused (-2 bookmarkChanged, with what is there now)",
         params=[param("itemList", "array", "[{ id, kind (folder | place), name, parentId, rank?, driveId?, path? }]"), param("versionBase", "integer", "the version they were read at")],
         result=returns("object", "{ version }"))
    @refusal_pass
    def bookmarkSet(self, itemList, versionBase):
        return self.space.bookmark_set(itemList, versionBase)

    # ============================================================ direct mode

    @api(kind="query", description="what a phone on the network of a share needs to ask it itself (host, account, password), sealed by the agent for the public key the phone made: nothing on the way reads it. -8 directNotOffered",
         params=[DRIVE_ID, param("publicKey", "string", "the public half of an RSA key of the device (base64 of its spki)")],
         result=returns("object", "{ sealed: { key, iv, data }, algorithm }"))
    @refusal_pass
    def directAccessGet(self, driveId, publicKey):
        return self.space.direct_access_get(driveId, publicKey)

    # =========================================================== public links

    @api(kind="query", description="the public links of the space, of one drive, or of one folder of it, the newest first",
         params=[param("driveId", "string", "the drive; absent: every link of the space", default=None), param("path", "string", "the folder; absent: every link of the drive", default=None)],
         result=returns("object", "{ linkList: [link], describe: { permissionList, durationSec, linkCountMax } }"))
    @refusal_pass
    def linkList(self, driveId=None, path=None):
        return self.space.link_list(driveId, path)

    @api(kind="command", description=f"a public link of a folder issued: anyone holding it reads the folder ({PERMISSION_READ}), and the folders below it where it gives {PERMISSION_DEEP}, until it ends or is revoked. it never changes anything",
         params=[DRIVE_ID, PATH, param("permissionList", "array", f"what it gives: {PERMISSION_READ} (always), {PERMISSION_DEEP}", default=None),
                 param("expire", "any", '"none" for a link without end, or { durationSec } from now'), param("note", "string", "what it is for", default="")],
         result=returns("object", "{ link }"))
    @refusal_pass
    def linkCreate(self, driveId, expire, path="", permissionList=None, note=""):
        return self.space.link_create(driveId, path, permissionList, expire, note)

    @api(kind="command", description="what a link gives, when it ends, or its note, changed. a validity set on a link that ended makes it active again",
         params=[DRIVE_ID, param("linkId", "string", "its id"), param("permissionList", "array", "what it gives", default=None),
                 param("expire", "any", '"none", or { durationSec } from now; absent: kept', default=None), param("note", "string", "what it is for", default=None)],
         result=returns("object", "{ link }"))
    @refusal_pass
    def linkSet(self, driveId, linkId, permissionList=None, expire=None, note=None):
        return self.space.link_set(driveId, linkId, permissionList, expire, note)

    @api(kind="command", description="a link revoked, at once: the next request of whoever holds it is refused", params=[DRIVE_ID, param("linkId", "string", "its id")], result=returns("object", "{ link }"))
    @refusal_pass
    def linkRevoke(self, driveId, linkId):
        return self.space.link_revoke(driveId, linkId)

    @api(kind="command", description="a link forgotten, in any state", params=[DRIVE_ID, param("linkId", "string", "its id")], result=returns("object", "{ linkId }"))
    @refusal_pass
    def linkRemove(self, driveId, linkId):
        return self.space.link_remove(driveId, linkId)

    # ==================================================== answered to anybody

    @api(kind="query", callerKindList=["public"], description=f"an api asked by whoever holds a public link of a folder, for that folder and nothing above it: {', '.join(LINK_API_LIST)}. a path asked is of the folder of the link; a link that is not deep reads its own folder alone",
         params=[param("token", "string", "the token of the link"), param("api", "string", "the api"), param("params", "object", "its parameters (no driveId)", default=None)],
         result=returns("object", "what the api answers"))
    @refusal_pass
    def linkCall(self, token, api, params=None):
        return self.space.link_call(token, api, params)

    @api(kind="query", callerKindList=["public"], description="an agent of this space asks where its queue, the table and the bucket are, which drives are bound to it, and a credential for an hour that reaches only what is its own. signed with the secret of the agent (file_protocol.connect_build)",
         params=[param("agentId", "string", "the agent"), param("timeMs", "integer", "when it was signed"), param("nonce", "string", "a random text"), param("sign", "string", "the signature")],
         result=returns("object", "{ serviceId, agentId, name, region, tableName, bucketName, queueUrl, credential, driveList, connectionList, heartbeatSec, timeMs }"))
    @refusal_pass
    def agentConnect(self, agentId, timeMs, nonce, sign):
        return self.space.agent_connect({"agentId": agentId, "timeMs": timeMs, "nonce": nonce, "sign": sign})
