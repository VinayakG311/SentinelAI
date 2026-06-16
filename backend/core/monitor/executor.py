"""
core/monitor/executor.py
-------------------------
Single place where all shell commands are run — by the poller (check_command)
and by the actor (restart_command, run_script, etc.).

Routing rule:
  server_host == "0.0.0.0"  →  run locally via asyncio subprocess
  anything else              →  run over SSH via asyncssh

This keeps poller.py and actor.py free of transport concerns — they just call
run_command() and get back (returncode, stdout, stderr).

SSH connection details come from the agent's AgentPermissionsORM row:
  credential_ref  — path to a private key file, e.g. ~/.ssh/id_rsa
                    if blank, asyncssh tries the SSH agent and default keys
  target_os       — used by callers to build the right command; not used here

Supported server_type values and how they map to execution:
  physical  →  SSH (or local if 0.0.0.0)
  aws       →  SSH to the EC2 host (0.0.0.0 = local, useful for testing)
  gcp       →  SSH to the GCE host
  azure     →  SSH to the Azure VM
  (All cloud types use the same SSH path for now. Cloud-native SDKs
   like boto3 SSM can be swapped in per-type in a later phase.)

Edge cases handled:
  - SSH key file does not exist       → clear error, not a cryptic asyncssh crash
  - SSH connection refused / timeout  → returned as (rc=-1, stderr=<reason>)
  - Command times out on remote host  → returned as (rc=-1, stderr="timed out")
  - Unknown host key                  → accepted automatically (known_hosts=None)
    Note: production deployments should supply a known_hosts file instead.
  - asyncssh not importable           → falls back to local with a warning
"""

import asyncio
import logging
import os
from typing import Any

log = logging.getLogger(__name__)

# How we decide "this is the local machine"
LOCAL_HOSTS = {"0.0.0.0", "localhost", "127.0.0.1", "::1"}

# Default SSH port — overridable via the credential_ref field later
DEFAULT_SSH_PORT = 22

# Seconds before we give up on a connection attempt
SSH_CONNECT_TIMEOUT = 10

# Seconds before we give up on a running command
COMMAND_TIMEOUT = 30


# ── Public API ─────────────────────────────────────────────────────────────

async def run_command(
    command: str,
    server_host: str,
    credential_ref: str | None = None,
    timeout: int = COMMAND_TIMEOUT,
) -> tuple[int, str, str]:
    """
    Run a shell command and return (returncode, stdout, stderr).

    Parameters
    ----------
    command         The shell command string to execute.
    server_host     IP or hostname of the target. "0.0.0.0" means local.
    credential_ref  Path to an SSH private key file. Optional — if absent,
                    asyncssh falls back to the SSH agent or ~/.ssh/id_rsa.
    timeout         Seconds before the command is forcibly terminated.

    Returns
    -------
    (returncode, stdout, stderr)
    returncode = -1 signals a transport/timeout error (not the command itself).
    """
    host = (server_host or "").strip()

    if host in LOCAL_HOSTS:
        return await _run_local(command, timeout)
    else:
        return await _run_ssh(command, host, credential_ref, timeout)


# ── Local execution ────────────────────────────────────────────────────────

async def _run_local(command: str, timeout: int) -> tuple[int, str, str]:
    """
    Execute a command on the local machine using asyncio subprocess.
    This is the same path that was used before remote execution was added.
    """
    log.debug("LOCAL  » %s", command)
    try:
        proc = await asyncio.create_subprocess_shell(
            command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout_b, stderr_b = await asyncio.wait_for(
            proc.communicate(), timeout=timeout
        )
        rc     = proc.returncode
        stdout = stdout_b.decode(errors="replace").strip()
        stderr = stderr_b.decode(errors="replace").strip()
        log.debug("LOCAL  « rc=%d  stdout=%r", rc, stdout[:80])
        return rc, stdout, stderr

    except asyncio.TimeoutError:
        # Kill the child process so it doesn't linger
        try:
            proc.kill()
        except Exception:
            pass
        msg = f"Local command timed out after {timeout}s"
        log.warning(msg)
        return -1, "", msg

    except Exception as exc:
        msg = f"Local execution error: {exc}"
        log.error(msg)
        return -1, "", msg


# ── SSH execution ──────────────────────────────────────────────────────────

async def _run_ssh(
    command: str,
    host: str,
    credential_ref: str | None,
    timeout: int,
) -> tuple[int, str, str]:
    """
    Execute a command on a remote host over SSH using asyncssh.

    Connection options:
      - known_hosts=None skips host-key verification (fine for dev/internal
        networks; pass a known_hosts path in production for security).
      - The SSH username defaults to the current OS user. Override by
        embedding it in host as "user@host" — we split that out below.
      - Key file is resolved from credential_ref; falls back to SSH agent.
    """
    try:
        import asyncssh  # lazy import so the module loads without asyncssh
    except ImportError:
        log.error(
            "asyncssh is not installed — cannot reach %s. "
            "Run: pip install asyncssh", host
        )
        return -1, "", "asyncssh not installed; cannot run remote commands"

    # Allow "user@host" in the host field as a convenience
    username = None
    if "@" in host:
        username, host = host.split("@", 1)

    # Resolve the key file path (expand ~ so users can write "~/.ssh/id_rsa")
    key_file = None
    if credential_ref:
        key_file = os.path.expanduser(credential_ref.strip())
        if not os.path.isfile(key_file):
            msg = (
                f"SSH key file not found: '{key_file}'. "
                f"Check the credential_ref field on this agent's permissions."
            )
            log.error(msg)
            return -1, "", msg

    log.debug("SSH    » %s  cmd=%s", host, command)

    # Build connection kwargs — only include keys that have actual values
    connect_kwargs: dict[str, Any] = {
        "host":             host,
        "port":             DEFAULT_SSH_PORT,
        "known_hosts":      None,       # see docstring — tighten in production
        "connect_timeout":  SSH_CONNECT_TIMEOUT,
    }
    if username:
        connect_kwargs["username"] = username
    if key_file:
        connect_kwargs["client_keys"] = [key_file]

    try:
        async with asyncssh.connect(**connect_kwargs) as conn:
            # run() returns an SSHCompletedProcess-like object
            result = await asyncio.wait_for(
                conn.run(command, check=False),   # check=False: don't raise on non-zero rc
                timeout=timeout,
            )

        rc     = result.exit_status if result.exit_status is not None else -1
        stdout = (result.stdout or "").strip()
        stderr = (result.stderr or "").strip()

        log.debug("SSH    « rc=%d  host=%s  stdout=%r", rc, host, stdout[:80])
        return rc, stdout, stderr

    except asyncio.TimeoutError:
        msg = f"SSH command timed out after {timeout}s on {host}"
        log.warning(msg)
        return -1, "", msg

    except asyncssh.DisconnectError as exc:
        msg = f"SSH disconnected from {host}: {exc}"
        log.error(msg)
        return -1, "", msg

    except asyncssh.PermissionDenied:
        key_hint = f" (key: {key_file})" if key_file else " (no key specified — tried SSH agent)"
        msg = (
            f"SSH permission denied on {host}{key_hint}. "
            f"Check that the key is correct and the remote user has access."
        )
        log.error(msg)
        return -1, "", msg

    except (asyncssh.ConnectionLost, OSError) as exc:
        # ConnectionLost covers "connection refused", DNS failure, etc.
        msg = f"SSH connection to {host} failed: {exc}"
        log.error(msg)
        return -1, "", msg

    except Exception as exc:
        msg = f"SSH unexpected error on {host}: {exc}"
        log.error(msg)
        return -1, "", msg
