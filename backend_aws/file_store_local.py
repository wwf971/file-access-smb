# the provider of file-remote on this machine, without aws: the script behind the
# frame of a provider, on a table, a bucket and queues in memory. what test.py runs and
# local_serve.py serves, and the proof that the script needs nothing of aws.
#
#   provider_local_make(config=None, config_patch=None, api_url=URL, bucket_url_base="")
#     -> (provider, resource)
#        provider   aws_utils.service_provider_util.ServiceProvider over the script
#        resource   what the script is handed: table (TableMemory), bucket (BucketMemory),
#                   platform (PlatformMemory: a QueueMemory per agent, no credential), config
#   template_local_build(config=None) -> (template name, template, use)
#        what the template is registered with at a subsystem of this machine (audience account)
#   path_local_add(config)      the modules of the provider importable by their top level
#                               names, as its lambda has them
#   agent_real_start(resource, agent_row, dir_data, label, host_mode)
#        A REAL AGENT of this process (../agent: agent_loop.agent_memory_start) on the queue
#        of an agent row: the agent needs nothing but the standard library for a folder of
#        this machine (smb requests need smbprotocol, small pictures pillow: it says what it lacks)

import sys
import time
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from config_gen import CONFIG_KEY, DIR_AGENT, DIR_BACKEND, DIR_PROTOCOL, config_load, service_config_build, service_define_path_get, use_build  # noqa: E402

URL_SUBSYSTEM_LOCAL = "http://127.0.0.1:45281"
TEMPLATE_DESCRIPTION = "The files of network disks and machines at home, read and changed from anywhere: local agents and the drives each reaches"
QUEUE_URL_PREFIX = "memory://queue/"


def path_local_add(config=None):
    """the backend and the protocol of this project, the standalone modules of aws_utils
    (remote_local_util puts those on the path), and service_define.py of react-doc as the
    module "service_define", by their top level names."""
    import aws_utils.remote_local_util  # noqa: F401  for what it puts on the path
    from aws_utils.service_register_util import service_define_load

    for dir_one in (DIR_BACKEND, DIR_PROTOCOL):
        if str(dir_one) not in sys.path:
            sys.path.insert(0, str(dir_one))
    service_define_load(service_define_path_get(config or config_load()).parents[2])


class PlatformMemory:
    """the platform adapter of this machine: a queue in memory per agent, no credential
    (an agent of this process is handed the table, its queue and the bucket themselves)."""

    def __init__(self):
        self.queue_by_url = {}
        self.credential_ask_list = []

    def place_get(self):
        return {"region": "local", "tableName": "memory", "bucketName": "memory"}

    def queue_make(self, agent_id):
        from file_cloud import QueueMemory

        url = f"{QUEUE_URL_PREFIX}{agent_id}"
        self.queue_by_url.setdefault(url, QueueMemory())
        return url

    def queue_remove(self, queue_url):
        self.queue_by_url.pop(queue_url, None)

    def queue_get(self, queue_url):
        from file_cloud import QueueMemory

        # a queue that was removed takes what is sent and hands it to nobody
        return self.queue_by_url.get(queue_url) or QueueMemory()

    def credential_issue(self, agent_id, queue_url):
        self.credential_ask_list.append({"agentId": agent_id, "queueUrl": queue_url})
        return None


def provider_local_make(config=None, config_patch=None, api_url=URL_SUBSYSTEM_LOCAL, bucket_url_base="", time_ms_get=None):
    config = config or config_load()
    path_local_add(config)
    from aws_utils import dict_update_deep
    from file_cloud import BucketMemory, TableMemory
    from file_service import FileService
    from service_provider_util import ServiceProvider

    service_config = service_config_build(config, api_url)
    dict_update_deep(service_config, config_patch or {})
    resource = {"table": TableMemory(), "bucket": BucketMemory(bucket_url_base), "platform": PlatformMemory(), "config": service_config}
    return ServiceProvider(FileService, lambda: resource, None, time_ms_get or (lambda: int(time.time() * 1000))), resource


def template_local_build(config=None):
    config = config or config_load()
    use = dict(use_build(config), audience="account", nameList=[], roleList=[])
    return config[CONFIG_KEY]["template_name"], {"kind": "app", "description": TEMPLATE_DESCRIPTION, "config": {}}, use


def agent_real_start(resource, agent_row, dir_data, label="an agent of this process", host_mode="rw"):
    """a real agent of ../agent on the queue of agent_row, its threads started -> the agent."""
    for dir_one in (DIR_PROTOCOL, DIR_AGENT):
        if str(dir_one) not in sys.path:
            sys.path.insert(0, str(dir_one))
    from agent_loop import agent_memory_start

    queue = resource["platform"].queue_get(agent_row["queueUrl"])
    return agent_memory_start(str(dir_data), agent_row["agentId"], agent_row["secret"], resource["table"], queue, resource["bucket"], label=label, host_mode=host_mode)
