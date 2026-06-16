"""
core/preprocessing/commands.py
-------------------------------
Builds the exact shell commands needed to check a given event category,
adapted for the target operating system.

Design rule: every function returns a dict with:
  {
    "check_command":   str  — command to detect if the event condition is true
    "verify_command":  str  — command to confirm after an action succeeds
    "info_command":    str  — command to gather extra context / metadata
    "runtime_hint":    str  — human-readable description of what we're checking
  }

The preprocessing AI agent calls these to validate the event target exists
and to capture discovery data. The monitor runtime uses "check_command" on
every poll tick.
"""

from typing import Any


# ── OS-specific command templates ─────────────────────────────────────────

def _process_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to check whether a process is running."""
    if os_type == "windows":
        return {
            "check_command":  f'tasklist /FI "IMAGENAME eq {target}*" /NH',
            "verify_command": f'tasklist /FI "IMAGENAME eq {target}*" /NH',
            "info_command":   f'wmic process where "name like \'{target}%\'" get ProcessId,Name,CommandLine /FORMAT:csv',
            "runtime_hint":   f"Check if process '{target}' appears in tasklist",
            "success_pattern": target,   # substring that must appear in output for process to be "running"
        }
    elif os_type == "macos":
        return {
            "check_command":  f"pgrep -x '{target}' || pgrep -f '{target}'",
            "verify_command": f"pgrep -x '{target}' || pgrep -f '{target}'",
            "info_command":   f"ps aux | grep -i '{target}' | grep -v grep",
            "runtime_hint":   f"Check PID of process '{target}' via pgrep",
            "success_pattern": "",   # exit code 0 = running
        }
    else:  # linux (default)
        return {
            "check_command":  f"pgrep -x '{target}' || pgrep -f '{target}'",
            "verify_command": f"systemctl is-active '{target}' 2>/dev/null || pgrep -x '{target}'",
            "info_command":   f"ps aux | grep -i '{target}' | grep -v grep; systemctl status '{target}' 2>/dev/null | head -5",
            "runtime_hint":   f"Check PID of process '{target}' via pgrep / systemctl",
            "success_pattern": "",
        }


def _port_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to check whether a port is listening."""
    port = target.strip()
    if os_type == "windows":
        return {
            "check_command":  f"netstat -ano | findstr :{port}",
            "verify_command": f"netstat -ano | findstr :{port}",
            "info_command":   f"netstat -ano | findstr :{port}",
            "runtime_hint":   f"Check if port {port} is in LISTENING state",
            "success_pattern": f":{port}",
        }
    elif os_type == "macos":
        return {
            "check_command":  f"lsof -iTCP:{port} -sTCP:LISTEN -t",
            "verify_command": f"lsof -iTCP:{port} -sTCP:LISTEN -t",
            "info_command":   f"lsof -iTCP:{port} -sTCP:LISTEN",
            "runtime_hint":   f"Check if port {port} is bound (lsof)",
            "success_pattern": "",
        }
    else:  # linux
        return {
            "check_command":  f"ss -tlnp | grep ':{port} ' || netstat -tlnp 2>/dev/null | grep ':{port} '",
            "verify_command": f"ss -tlnp | grep ':{port} '",
            "info_command":   f"ss -tlnp | grep ':{port} '; fuser {port}/tcp 2>/dev/null",
            "runtime_hint":   f"Check if port {port} is in LISTEN state via ss/netstat",
            "success_pattern": f":{port}",
        }


def _cpu_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to read CPU usage percentage."""
    if os_type == "windows":
        return {
            "check_command":  "wmic cpu get loadpercentage /value",
            "verify_command": "wmic cpu get loadpercentage /value",
            "info_command":   "wmic cpu get loadpercentage,name /value",
            "runtime_hint":   "Read CPU load % via wmic",
            "parse_pattern":  "LoadPercentage=",
        }
    elif os_type == "macos":
        return {
            "check_command":  "top -l 1 -n 0 | grep 'CPU usage' | awk '{print $3}' | tr -d '%'",
            "verify_command": "top -l 1 -n 0 | grep 'CPU usage' | awk '{print $3}' | tr -d '%'",
            "info_command":   "top -l 1 -n 0 | grep -E 'CPU|Load'",
            "runtime_hint":   "Read CPU usage % via top",
            "parse_pattern":  "",
        }
    else:  # linux
        return {
            "check_command":  "awk '{u=$2+$4; t=$2+$4+$5; if (NR==1){u1=u;t1=t} else print int(($2+$4-u1)*100/(t-t1))}' <(grep 'cpu ' /proc/stat) <(sleep 0.5; grep 'cpu ' /proc/stat)",
            "verify_command": "grep 'cpu ' /proc/stat | awk '{usage=($2+$4)*100/($2+$4+$5)} END {print usage}'",
            "info_command":   "uptime; cat /proc/loadavg",
            "runtime_hint":   "Calculate CPU % from /proc/stat",
            "parse_pattern":  "",
        }


def _memory_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to read memory usage percentage."""
    if os_type == "windows":
        return {
            "check_command":  "wmic OS get FreePhysicalMemory,TotalVisibleMemorySize /value",
            "verify_command": "wmic OS get FreePhysicalMemory,TotalVisibleMemorySize /value",
            "info_command":   "wmic OS get FreePhysicalMemory,TotalVisibleMemorySize,TotalVirtualMemorySize /value",
            "runtime_hint":   "Read memory usage via wmic",
            "parse_pattern":  "FreePhysicalMemory=",
        }
    elif os_type == "macos":
        return {
            "check_command":  "vm_stat | perl -ne '/page size of (\\d+)/ and $size=$1; /Pages active:\\s+(\\d+)/ and printf(\"%.0f\\n\", $1*$size/1048576)'",
            "verify_command": "vm_stat | grep 'Pages active'",
            "info_command":   "vm_stat; sysctl hw.memsize",
            "runtime_hint":   "Read memory usage via vm_stat",
            "parse_pattern":  "",
        }
    else:  # linux
        return {
            "check_command":  "free | awk '/Mem:/ {printf \"%.0f\", ($3/$2)*100}'",
            "verify_command": "free -m | awk '/Mem:/'",
            "info_command":   "free -h; cat /proc/meminfo | head -10",
            "runtime_hint":   "Read memory % from free command",
            "parse_pattern":  "",
        }


def _disk_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to read disk usage for a mount point or drive."""
    mount = target.strip() or "/"
    if os_type == "windows":
        # Convert unix-style path to drive letter if needed
        drive = mount.replace("/", "").upper() or "C"
        return {
            "check_command":  f"wmic logicaldisk where DeviceID='{drive}:' get Size,FreeSpace /value",
            "verify_command": f"wmic logicaldisk where DeviceID='{drive}:' get FreeSpace /value",
            "info_command":   f"wmic logicaldisk where DeviceID='{drive}:' get Size,FreeSpace,FileSystem /value",
            "runtime_hint":   f"Read disk usage for drive {drive}:",
            "parse_pattern":  "FreeSpace=",
        }
    elif os_type == "macos":
        return {
            "check_command":  f"df -k '{mount}' | awk 'NR==2 {{print $5}}' | tr -d '%'",
            "verify_command": f"df -h '{mount}'",
            "info_command":   f"df -h '{mount}'; diskutil info '{mount}' 2>/dev/null | head -10",
            "runtime_hint":   f"Read disk % used on {mount} via df",
            "parse_pattern":  "",
        }
    else:  # linux
        return {
            "check_command":  f"df -k '{mount}' | awk 'NR==2 {{print $5}}' | tr -d '%'",
            "verify_command": f"df -h '{mount}'",
            "info_command":   f"df -h '{mount}'; stat -f '{mount}' 2>/dev/null || stat '{mount}'",
            "runtime_hint":   f"Read disk % used on {mount} via df",
            "parse_pattern":  "",
        }


def _log_pattern_commands(target: str, os_type: str) -> dict[str, Any]:
    """Commands to tail a log file and search for a pattern."""
    # target format: "pattern|/path/to/log"  OR just "/path/to/log"
    parts = target.split("|", 1)
    log_path = parts[0].strip() if len(parts) == 1 else parts[1].strip()
    pattern  = parts[0].strip() if len(parts) == 2 else "ERROR"

    if os_type == "windows":
        return {
            "check_command":  f'findstr /i "{pattern}" "{log_path}"',
            "verify_command": f'findstr /i "{pattern}" "{log_path}"',
            "info_command":   f'type "{log_path}" | findstr /i "{pattern}"',
            "runtime_hint":   f"Search for '{pattern}' in {log_path}",
            "success_pattern": pattern,
        }
    else:  # linux / macos share grep
        return {
            "check_command":  f"tail -n 100 '{log_path}' | grep -c '{pattern}'",
            "verify_command": f"tail -n 10 '{log_path}'",
            "info_command":   f"tail -n 50 '{log_path}' | grep '{pattern}' | head -5",
            "runtime_hint":   f"Count occurrences of '{pattern}' in last 100 lines of {log_path}",
            "success_pattern": "",  # non-zero count = pattern found
        }


# ── Public dispatcher ──────────────────────────────────────────────────────

CATEGORY_DISPATCH = {
    "process_health": _process_commands,
    "port":           _port_commands,
    "cpu":            _cpu_commands,
    "memory":         _memory_commands,
    "disk":           _disk_commands,
    "log_pattern":    _log_pattern_commands,
    "custom":         _process_commands,   # fallback to process check
}


def build_runtime_commands(category: str, target_metric: str, os_type: str) -> dict[str, Any]:
    """
    Return the OS-appropriate commands for a given event category and target.
    Always succeeds — unknown categories fall back to a generic check.
    """
    builder = CATEGORY_DISPATCH.get(category, _process_commands)
    cmds = builder(target_metric, os_type)
    cmds["category"] = category
    cmds["target_metric"] = target_metric
    cmds["os_type"] = os_type
    return cmds
