# what only a platform has, on aws: the queue of an agent (made, removed, sent to) and
# the credential of an agent. the platform adapter file_space.Space works on.
#
# THE CREDENTIAL OF AN AGENT. an agent holds no key of aws. agentConnect answers it a
# credential of the role ROLE_AGENT (assumed by the role of this function), for an hour,
# with a SESSION POLICY that narrows the role to what is the agent's own:
#
#   its queue                       receive, delete, change visibility, attributes
#   the table, by its leading key   a#{agentId}: what it says of itself, the results of its tasks, its jobs
#   the bucket                      stage/{agentId}/*: what is on its way through it (and the keys of the
#                                   bucket listed, so a missing object reads as missing)
#
# the role itself may do that for every agent of the deployment; what a session may do is
# the intersection of the two (session_policy_build).

import json

from file_cloud_aws import QueueSqs
from file_protocol import pk_agent, stage_prefix

CREDENTIAL_DURATION_SEC = 3600


def queue_arn_of_url(queue_url, region, account_id):
    return f"arn:aws:sqs:{region}:{account_id}:{str(queue_url).rstrip('/').rsplit('/', 1)[-1]}"


def session_policy_build(region, account_id, table_name, bucket_name, queue_arn, agent_id):
    """the session policy of the credential of one agent (see the top of this file). it says
    WHICH resources: which actions is said by the policy of the role itself
    (../ensure_architect.py: agent_role_policy_build), and a session may do only what both allow."""
    arn_bucket = f"arn:aws:s3:::{bucket_name}"
    return {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": "sqs:*", "Resource": queue_arn},
        {
            "Effect": "Allow", "Action": "dynamodb:*", "Resource": f"arn:aws:dynamodb:{region}:{account_id}:table/{table_name}",
            "Condition": {"ForAllValues:StringEquals": {"dynamodb:LeadingKeys": [pk_agent(agent_id)]}},
        },
        {"Effect": "Allow", "Action": "s3:*", "Resource": f"{arn_bucket}/{stage_prefix(agent_id)}*"},
        # so that an object that is not there is answered as missing (404), not as denied (403): s3
        # decides that by ListBucket on the bucket itself. what a listing shows is keys alone (ids and
        # digests), never a name or a byte
        {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": arn_bucket},
    ]}


class PlatformAws:
    """sqs, sts: boto3 clients. queue_prefix: the name of the queue of an agent is
    {queue_prefix}{agentId}. queue_attribute: { retentionSec, visibilitySec }."""

    def __init__(self, sqs, sts, region, account_id, table_name, bucket_name, queue_prefix, role_agent_arn, name_prefix, queue_attribute=None):
        self.sqs = sqs
        self.sts = sts
        self.region = region
        self.account_id = account_id
        self.table_name = table_name
        self.bucket_name = bucket_name
        self.queue_prefix = queue_prefix
        self.role_agent_arn = role_agent_arn
        self.name_prefix = name_prefix
        self.queue_attribute = queue_attribute or {}

    def place_get(self):
        return {"region": self.region, "tableName": self.table_name, "bucketName": self.bucket_name}

    def queue_make(self, agent_id):
        """the queue of an agent: a standard queue, read by long polling, its messages
        encrypted at rest. a queue of that name that is there already is answered as it is."""
        made = self.sqs.create_queue(
            QueueName=f"{self.queue_prefix}{agent_id}",
            Attributes={
                "ReceiveMessageWaitTimeSeconds": "20",
                "MessageRetentionPeriod": str(int(self.queue_attribute.get("retentionSec") or 86400)),
                "VisibilityTimeout": str(int(self.queue_attribute.get("visibilitySec") or 120)),
                "SqsManagedSseEnabled": "true",
            },
            tags={"name-prefix": self.name_prefix, "agent-id": agent_id},
        )
        return made["QueueUrl"]

    def queue_remove(self, queue_url):
        try:
            self.sqs.delete_queue(QueueUrl=queue_url)
        except Exception as error:  # noqa: BLE001
            # a queue that is gone already is gone
            if getattr(error, "response", {}).get("Error", {}).get("Code") not in ("AWS.SimpleQueueService.NonExistentQueue", "QueueDoesNotExist"):
                raise

    def queue_get(self, queue_url):
        return QueueSqs(self.sqs, queue_url)

    def credential_issue(self, agent_id, queue_url):
        policy = json.dumps(session_policy_build(
            self.region, self.account_id, self.table_name, self.bucket_name, queue_arn_of_url(queue_url, self.region, self.account_id), agent_id,
        ), separators=(",", ":"))
        answer = self.sts.assume_role(
            RoleArn=self.role_agent_arn, RoleSessionName=f"agent-{agent_id}"[:64], DurationSeconds=CREDENTIAL_DURATION_SEC, Policy=policy,
        )
        credential = answer["Credentials"]
        return {
            "accessKeyId": credential["AccessKeyId"], "secretAccessKey": credential["SecretAccessKey"], "sessionToken": credential["SessionToken"],
            "expireMs": int(credential["Expiration"].timestamp() * 1000),
        }
