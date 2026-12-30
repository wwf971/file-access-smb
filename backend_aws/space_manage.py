# what an operator does from this machine with the space of ONE account of the deployment,
# without its password: every request goes to the maintenance door of the backend service
# subsystem (its api function invoked by the deploy user), as that account, so it is what the
# portal Manage would do, and the account's page shows it afterwards.
#
#   python3 space_manage.py [--user-id U] COMMAND ...
#
#   space                                       the space: its agents and drives (made when the account has none)
#   agent-create NAME                           an agent made: prints its join token, what it is installed with
#   agent-token AGENT                           the join token of an agent, again
#   agent-list
#   agent-call AGENT OP [PARAMS_JSON]           a management op of an agent: agentInfo, settingSet, lookList,
#        [--secret JSON | --secret-file FILE    connectionCheck, connectionLook (and, of the version before:
#         | --password-ask]                     locationList, locationSet, locationRemove). a password goes in what
#                                               the call carries that is kept nowhere (secret): typed at a prompt,
#                                               or a file holding { password }
#   connection-list                             the connections of the space: how an agent reaches a storage
#   connection-create NAME --agent AGENT --kind smb|ftp|webdav|nfs [--folder F] [the fields of its kind]
#        [--password-ask | --secret-file FILE]  smb: --host [--port] [--user] [--domain] [--no-direct]
#                                               ftp: --host [--port] [--user] [--security none|tls]
#                                               webdav: --url [--user]        nfs: --host --export [--version 3|4]
#                                               the password of its account is typed at a prompt (--password-ask):
#                                               it reaches the agent and is kept by it alone
#   connection-set CONNECTION [--name N] [--folder F] [fields] [--direct | --no-direct] [--password-ask]
#                                               what is absent stays; --password-ask: its password replaced
#   connection-check CONNECTION                 its server asked by its agent now (smb: the shares the account sees)
#   connection-look CONNECTION [PATH] [--share S]   the folders of a folder of it
#   connection-remove CONNECTION [--deep]       refused while a drive names it, unless --deep: its drives go with it
#   connection-migrate [--dry-run]              the network places of the version before taken up as connections:
#                                               prints what it did (or would do)
#   drive-create NAME (--connection CONNECTION [--share S] [--path P] | --agent AGENT --access JSON) [--editable]
#                                               a file access point: a folder of a connection (smb: of a share of
#                                               it), or of the machine of an agent ({ "kind": "local", "path": … })
#   drive-list
#   drive-set DRIVE [--name N] [--editable | --read-only] [--off | --on] [--access JSON] [--agent AGENT]
#                                               --off: the drive turned off (kept and listed; nothing reads it, its
#                                               public links open nothing) until --on
#   drive-check DRIVE                           its folder looked at by its agent now
#   drive-remove DRIVE                          the drive and its public links (nothing on the disk is touched)
#   ls DRIVE [PATH]                             what a folder of a drive holds
#   api NAME [PARAMS_JSON]                      any api of the template, as it is
#   space-remove                                the space deleted (asks confirm-YYYYMMDD): its agents and
#                                               their queues, its drives, bookmarks and links. an agent
#                                               still running keeps its places, and is joined to another
#                                               space with a new token (agent_send.py join)
#
#   AGENT, DRIVE, CONNECTION: an id or a name of the space.
#   --user-id: the account; absent: space.userId of product.0.yaml of this folder (git-ignored), else its
#   operator.userId.
#
# the account must be allowed the template (the audience of file-remote: a role, by default
# product-file-remote; or an allowance an account admin gave it): the subsystem says so otherwise.

import argparse
import getpass
import json
import sys
import time
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

import yaml  # noqa: E402

from aws_utils import maintain_invoke  # noqa: E402
from aws_utils import delete_confirm  # noqa: E402
from config_gen import CONFIG_KEY, aws_client_make, config_load, space_user_id_get, subsystem_gen_load  # noqa: E402

class Door:
    """the subsystem at its maintenance door, as one account."""

    def __init__(self, config, user_id):
        self.config = config
        self.user_id = user_id
        self.lambda_client = aws_client_make(config, "lambda")
        self.function_name = subsystem_gen_load()["api_function"]
        self.template_name = config[CONFIG_KEY]["template_name"]

    def request(self, method, path, args):
        answer = maintain_invoke(self.lambda_client, self.function_name, self.user_id, method, path, args, time_zone="+09")
        if answer.get("code") != 0:
            raise SystemExit(f"{method} {path}{' ' + str(args.get('api')) if args.get('api') else ''} answered {answer.get('code')}: {answer.get('message')} {json.dumps(answer.get('data'), ensure_ascii=False) if answer.get('data') else ''}")
        return answer.get("data")

    def space_find(self):
        """the instance of the account, or None."""
        registry = self.request("GET", "/registry", {})
        found = [one for one in registry.get("instanceList") or [] if (one.get("template") or {}).get("name") == self.template_name]
        return found[0] if found else None

    def space_ensure(self):
        """the instance of the account: its space, made when it has none."""
        registry = self.request("GET", "/registry", {})
        found = [one for one in registry.get("instanceList") or [] if (one.get("template") or {}).get("name") == self.template_name]
        if found:
            return found[0]
        made = self.request("POST", "/instance/create", {"templateName": self.template_name})["instance"]
        print(f"(the account had no space: made {made['serviceId']})")
        return made

    def api(self, api_name, params=None, secret=None):
        args = {"target": {"templateName": self.template_name}, "api": api_name, "params": params or {}}
        if secret:
            args["secret"] = secret
        return self.request("POST", "/api/call", args)


def json_arg(text, what):
    if text is None:
        return None
    try:
        return json.loads(text)
    except ValueError as error:
        raise SystemExit(f"{what} is json: {error}")


def name_resolve(item_list, key_id, given, what):
    """an agent or a vault named by its id or its name -> its id."""
    for one in item_list:
        if one[key_id] == given:
            return given
    match_list = [one for one in item_list if one.get("name") == given]
    if len(match_list) == 1:
        return match_list[0][key_id]
    raise SystemExit(f"no {what} {given!r} in the space" if not match_list else f"several {what}s are called {given!r}: name it by its id")


def secret_read(args):
    if args.password_ask:
        return {"password": getpass.getpass("the password of the account (kept by the agent alone): ")}
    if getattr(args, "secret_file", None):
        held = yaml.safe_load(Path(args.secret_file).read_text(encoding="utf-8"))
        if not isinstance(held, dict):
            raise SystemExit(f"{args.secret_file} holds no mapping")
        return held
    return json_arg(getattr(args, "secret", None), "--secret")


CONNECTION_FIELD_ARG_LIST = [("host", str), ("port", int), ("user", str), ("domain", str), ("security", str), ("url", str), ("export", str), ("version", int)]


def connection_arg_add(parser):
    """the arguments that say the fields of a connection, the folder it lies in, and how its password is given."""
    for name, kind in CONNECTION_FIELD_ARG_LIST:
        parser.add_argument(f"--{name}", type=kind)
    parser.add_argument("--folder", help="the virtual folder it lies in: names joined by /")
    parser.add_argument("--direct", action="store_true", help="smb: a phone on its network may ask the share itself")
    parser.add_argument("--no-direct", action="store_true", help="smb: its password never leaves the agent")
    parser.add_argument("--password-ask", action="store_true", help="the password of its account typed at a prompt")
    parser.add_argument("--secret-file", help="a yaml or json file holding { password }")


def connection_params_read(args):
    params = {name: getattr(args, name) for name, _kind in CONNECTION_FIELD_ARG_LIST if getattr(args, name) is not None}
    if args.folder is not None:
        params["folder"] = args.folder
    if args.direct and args.no_direct:
        raise SystemExit("--direct or --no-direct, not both")
    if args.direct or args.no_direct:
        params["isDirectOffered"] = bool(args.direct)
    return params


def connection_line(connection):
    state = connection.get("state") or {}
    field_text = "  ".join(f"{key} {connection[key]}" for key in ("host", "port", "url", "export", "version", "user", "domain", "security") if connection.get(key) not in (None, ""))
    return (f"{connection['connectionId']}  {connection['name']:20} {connection['kind']:6} agent {connection['agentId']}  {state.get('state', ''):12} "
            f"{'password kept' if connection.get('hasSecret') else 'no password  '}  {('folder ' + connection['folder'] + '  ') if connection.get('folder') else ''}{field_text}"
            + (f"\n    {state['message']}" if state.get("message") else ""))


def show(value):
    print(json.dumps(value, indent=2, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description="the space of one account of file-remote, worked from this machine")
    parser.add_argument("--user-id", default="", help="the account; absent: space.userId of product.0.yaml of this folder, else its operator.userId")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("space")
    sub.add_parser("agent-create").add_argument("name")
    sub.add_parser("agent-token").add_argument("agent")
    sub.add_parser("agent-list")
    call = sub.add_parser("agent-call")
    call.add_argument("agent")
    call.add_argument("op")
    call.add_argument("params", nargs="?")
    call.add_argument("--secret", help="json: what the call carries that is kept nowhere ({ password })")
    call.add_argument("--secret-file", help="a yaml or json file holding that mapping")
    call.add_argument("--password-ask", action="store_true", help="the password typed at a prompt")
    sub.add_parser("connection-list")
    made = sub.add_parser("connection-create")
    made.add_argument("name")
    made.add_argument("--agent", required=True)
    made.add_argument("--kind", required=True, choices=["smb", "ftp", "webdav", "nfs"])
    connection_arg_add(made)
    changed = sub.add_parser("connection-set")
    changed.add_argument("connection")
    changed.add_argument("--name")
    connection_arg_add(changed)
    sub.add_parser("connection-check").add_argument("connection")
    look = sub.add_parser("connection-look")
    look.add_argument("connection")
    look.add_argument("path", nargs="?", default="")
    look.add_argument("--share", help="smb: the share looked into")
    gone = sub.add_parser("connection-remove")
    gone.add_argument("connection")
    gone.add_argument("--deep", action="store_true", help="the drives that name it go with it")
    sub.add_parser("connection-migrate").add_argument("--dry-run", action="store_true", help="only what it would do")
    create = sub.add_parser("drive-create")
    create.add_argument("name")
    create.add_argument("--connection", help="the connection it is a folder of (an id or a name)")
    create.add_argument("--share", help="smb: the share of the connection")
    create.add_argument("--path", default="", help="the folder below the connection (the share): names joined by /")
    create.add_argument("--agent", help="a folder of the machine of an agent: the agent (with --access)")
    create.add_argument("--access", help='json: { "kind": "local", "path": ... }; or the whole access of a drive of a connection')
    create.add_argument("--editable", action="store_true", help="a page may change it (read only otherwise)")
    sub.add_parser("drive-list")
    drive_set = sub.add_parser("drive-set")
    drive_set.add_argument("drive")
    drive_set.add_argument("--name")
    drive_set.add_argument("--editable", action="store_true")
    drive_set.add_argument("--read-only", action="store_true")
    drive_set.add_argument("--off", action="store_true", help="turned off: kept and listed, read by nothing, its public links open nothing")
    drive_set.add_argument("--on", action="store_true", help="in use again")
    drive_set.add_argument("--access", help="json: how it is reached from now")
    drive_set.add_argument("--agent", help="the agent that reaches it from now")
    sub.add_parser("drive-check").add_argument("drive")
    sub.add_parser("drive-remove").add_argument("drive")
    ls = sub.add_parser("ls")
    ls.add_argument("drive")
    ls.add_argument("path", nargs="?", default="")
    raw = sub.add_parser("api")
    raw.add_argument("name")
    raw.add_argument("params", nargs="?")
    sub.add_parser("space-remove")
    args = parser.parse_args()

    user_id = args.user_id or space_user_id_get()
    if not user_id:
        raise SystemExit("which account: --user-id, or space.userId / operator.userId of product.0.yaml of this folder")
    door = Door(config_load(), user_id)
    if args.command == "space-remove":
        found = door.space_find()
        if found is None:
            print(f"the account {user_id} has no space")
            return 0
        try:
            held = door.api("spaceGet")
            what = f"its {len(held['agentList'])} agent(s) and {len(held['driveList'])} drive(s)"
        except SystemExit as error:
            # a space whose removal stopped half way takes no call: what it holds is not known
            what = f"whatever it still holds ({error})"
        delete_confirm(
            f"The space {found['serviceId']} of the account {user_id} will be deleted with {what}: their rows, queues, "
            "bookmarks and public links. The files at home are not touched."
        )
        door.request("POST", "/instance/delete", {"serviceId": found["serviceId"]})
        print(f"the space {found['serviceId']} is deleted")
        return 0
    instance = door.space_ensure()

    def space():
        return door.api("spaceGet")

    def agent_id_of(given):
        return name_resolve(space()["agentList"], "agentId", given, "agent")

    def drive_id_of(given):
        return name_resolve(space()["driveList"], "driveId", given, "drive")

    def connection_of(given):
        found = space()["connectionList"]
        connection_id = name_resolve(found, "connectionId", given, "connection")
        return next(one for one in found if one["connectionId"] == connection_id)

    def told_print(made):
        if not made["isAgentTold"]:
            print(f"the agent was not told now ({made.get('agentMessage')}): it takes the connection up when it connects")

    if args.command == "space":
        print(f"the space {instance['serviceId']} of the account {user_id}")
        show(space())
    elif args.command == "agent-create":
        made = door.api("agentCreate", {"name": args.name})
        print(f"agent {made['agent']['name']} ({made['agent']['agentId']}) made. its join token (install it with it; it is a secret):")
        print(made["joinToken"])
    elif args.command == "agent-token":
        print(door.api("agentJoinTokenGet", {"agentId": agent_id_of(args.agent)})["joinToken"])
    elif args.command == "agent-list":
        for agent in space()["agentList"]:
            state = agent.get("state") or {}
            print(f"{agent['agentId']}  {agent['name']:20} {'online' if agent['isOnline'] else 'away  '}  {state.get('version', '')} {(state.get('host') or {}).get('name', '')} {state.get('runMode', '')}")
    elif args.command == "agent-call":
        show(door.api("agentCall", {"agentId": agent_id_of(args.agent), "op": args.op, "params": json_arg(args.params, "PARAMS_JSON") or {}}, secret_read(args)))
    elif args.command == "connection-list":
        found = space()
        for connection in found["connectionList"]:
            print(connection_line(connection))
            for drive in found["driveList"]:
                if (drive.get("access") or {}).get("connectionId") == connection["connectionId"]:
                    print(f"    drive {drive['driveId']}  {drive['name']:20} {json.dumps({key: value for key, value in drive['access'].items() if key in ('share', 'path')}, ensure_ascii=False)}")
        if found.get("connectionFolderList"):
            print(f"folders made by hand: {', '.join(found['connectionFolderList'])}")
        place_list = [drive for drive in found["driveList"] if (drive.get("access") or {}).get("location") and not (drive.get("access") or {}).get("connectionId")]
        if place_list:
            print(f"{len(place_list)} drive(s) still name a place of the version before ({', '.join(drive['name'] for drive in place_list)}): connection-migrate takes them up once their agent is updated")
    elif args.command == "connection-create":
        made = door.api("connectionCreate", dict(connection_params_read(args), agentId=agent_id_of(args.agent), name=args.name, kind=args.kind), secret_read(args))
        print(connection_line(made["connection"]))
        told_print(made)
    elif args.command == "connection-set":
        params = dict(connection_params_read(args), connectionId=connection_of(args.connection)["connectionId"])
        if args.name:
            params["name"] = args.name
        made = door.api("connectionSet", params, secret_read(args))
        print(connection_line(made["connection"]))
        told_print(made)
    elif args.command == "connection-check":
        show(door.api("connectionCheck", {"connectionId": connection_of(args.connection)["connectionId"]}))
    elif args.command == "connection-look":
        params = {"connectionId": connection_of(args.connection)["connectionId"], "path": args.path}
        if args.share:
            params["share"] = args.share
        found = door.api("connectionLook", params)
        for entry in found["entryList"]:
            print(f"{'d' if entry['isDir'] else '-'} {entry['name']}")
        print(f"{len(found['entryList'])} thing(s) in {found['path'] or 'its root'}{' (more)' if found.get('isMore') else ''}")
    elif args.command == "connection-remove":
        show(door.api("connectionRemove", {"connectionId": connection_of(args.connection)["connectionId"], "isDeep": bool(args.deep)}))
    elif args.command == "connection-migrate":
        found = door.api("connectionMigrate", {"isDryRun": bool(args.dry_run)})
        does = "would be" if found["isDryRun"] else "was"
        for connection in found["connectionList"]:
            print(f"the connection {connection['name']} ({connection['connectionId']}, {connection['kind']} {connection.get('host') or ''}) {does} given its row")
        for drive in found["driveList"]:
            print(f"the drive {drive['name']} ({drive['driveId']}) {does} made to name the connection {drive['connectionId']} in the place of the place {drive['location']}")
        for drive in found["skippedList"]:
            print(f"the drive {drive['name']} ({drive['driveId']}) still names the place {drive['location']}: {drive['why']}")
        if not (found["connectionList"] or found["driveList"] or found["skippedList"]):
            print("nothing of the version before is left: every drive of a connection names it")
    elif args.command == "drive-create":
        if args.connection:
            connection = connection_of(args.connection)
            access = {"kind": connection["kind"], "connectionId": connection["connectionId"], "path": args.path}
            if args.share:
                access["share"] = args.share
            params = {"name": args.name, "access": access}
        elif args.access:
            params = {"name": args.name, "access": json_arg(args.access, "--access")}
            if args.agent:
                params["agentId"] = agent_id_of(args.agent)
        else:
            raise SystemExit("a drive is a folder of a connection (--connection, with --share for smb, and --path), or of the machine of an agent (--agent with --access)")
        made = door.api("driveCreate", dict(params, setting={"isEditable": bool(args.editable)}))
        show(made)
        if not made["isAgentTold"]:
            print(f"the agent was not told now ({made.get('agentMessage')}): it takes the drive up when it connects")
    elif args.command == "drive-list":
        for drive in space()["driveList"]:
            state = drive.get("state") or {}
            in_use = "off   " if (drive.get("setting") or {}).get("isDisabled") else "in use"
            print(f"{drive['driveId']}  {drive['name']:20} agent {drive['agentId']}  {in_use}  {'editable ' if drive['isEditable'] else 'read only'}  {state.get('state', '')} {state.get('message', '')}")
            print(f"    {json.dumps(drive['access'], ensure_ascii=False)}  direct: {json.dumps(drive.get('direct'), ensure_ascii=False)}")
    elif args.command == "drive-set":
        params = {"driveId": drive_id_of(args.drive)}
        if args.name:
            params["name"] = args.name
        if args.editable and args.read_only:
            raise SystemExit("--editable or --read-only, not both")
        if args.off and args.on:
            raise SystemExit("--off or --on, not both")
        setting = {}
        if args.editable or args.read_only:
            setting["isEditable"] = bool(args.editable)
        if args.off or args.on:
            setting["isDisabled"] = bool(args.off)
        if setting:
            params["setting"] = setting
        if args.access:
            params["access"] = json_arg(args.access, "--access")
        if args.agent:
            params["agentId"] = agent_id_of(args.agent)
        show(door.api("driveSet", params))
    elif args.command == "drive-check":
        show(door.api("driveCheck", {"driveId": drive_id_of(args.drive)}))
    elif args.command == "drive-remove":
        show(door.api("driveRemove", {"driveId": drive_id_of(args.drive)}))
    elif args.command == "ls":
        found = door.api("dirList", {"driveId": drive_id_of(args.drive), "path": args.path})
        for entry in found["entryList"]:
            print(f"{'d' if entry['isDir'] else '-'} {entry['size']:>14,} {time.strftime('%Y-%m-%d %H:%M', time.localtime(entry['mtimeMs'] / 1000))}  {entry['name']}")
        print(f"{len(found['entryList'])} of {found['total']}")
    elif args.command == "api":
        show(door.api(args.name, json_arg(args.params, "PARAMS_JSON") or {}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
