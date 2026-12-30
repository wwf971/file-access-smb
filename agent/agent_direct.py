# direct mode: what a phone needs to ask a share itself (its host, its account, its password),
# sealed for a key the phone made. design: ../doc/file-remote-direct.md#the-password-on-its-way
#
#   seal(public_key, access) -> { key, iv, data }      each base64
#       key    an AES-256 key sealed with RSA-OAEP (SHA-256) for the public key of the phone
#       data   the json of the access sealed with AES-GCM under that key and iv (its tag at the end)
#
# the same shape package/comp-mdx/file/file-direct-seal.js opens. the library cryptography comes
# with smbprotocol: an agent that asks shares has it.

import base64
import json
import os

from agent_error import CODE_BAD, CODE_NOT_READY, AgentError


def seal(public_key, access):
    try:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    except ImportError:
        raise AgentError(CODE_NOT_READY, "this agent was installed without the library cryptography", {"reason": "sealMissing"}) from None
    try:
        key_public = serialization.load_der_public_key(base64.b64decode(str(public_key)))
    except Exception:  # noqa: BLE001
        raise AgentError(CODE_BAD, "publicKey is the public half of a key (base64 of its spki)") from None
    if not isinstance(key_public, rsa.RSAPublicKey) or key_public.key_size < 2048:
        raise AgentError(CODE_BAD, "publicKey is an RSA key of 2048 bits or more")
    key = AESGCM.generate_key(bit_length=256)
    iv = os.urandom(12)
    data = AESGCM(key).encrypt(iv, json.dumps(access, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), None)
    key_sealed = key_public.encrypt(key, padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    return {name: base64.b64encode(value).decode("ascii") for name, value in (("key", key_sealed), ("iv", iv), ("data", data))}
