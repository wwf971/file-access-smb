# the local agent of file-remote as a container (python 3.12, linux/arm64 or amd64).
#
# the build context is the folder of the agent on its machine (agent_send.py sends it):
# agent/ and protocol/ (the modules, flat), requirements.txt. what the agent keeps (data/) is
# a folder of the machine beside it, bound in by agent-host.sh: the image holds none of it.
# nothing is mounted: a share, an ftp or a webdav server, an nfs export are asked from user space.
FROM python:3.12-slim
WORKDIR /app
# an nfs connection asks its server with the shared library libnfs of the system (agent_access_nfs.py
# loads it when one is first asked; the package libnfs-utils brings it under whatever name the release
# gives it). a build that does not reach the package index goes on without it: the agent then says
# capability.nfs.isSupported false with why, and everything else works
RUN (apt-get update && apt-get install -y --no-install-recommends libnfs-utils && rm -rf /var/lib/apt/lists/*) \
    || echo "built without libnfs: this agent takes no nfs connection"
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY protocol/*.py ./protocol/
COPY agent/*.py ./agent/
ENV FILE_REMOTE_AGENT_DATA=/app/data \
    FILE_REMOTE_AGENT_RUN_MODE=container \
    FILE_REMOTE_AGENT_API_HOST=0.0.0.0 \
    PYTHONUNBUFFERED=1
STOPSIGNAL SIGTERM
CMD ["python3", "agent/agent_main.py", "run"]
