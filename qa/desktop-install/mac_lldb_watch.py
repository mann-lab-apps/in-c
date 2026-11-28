"""Record the faulting selected thread in an LLDB batch session."""
from pathlib import Path
import json
import shlex

import lldb


def snapshot(debugger, command, result, _):
    pid_text, output_path = shlex.split(command)
    pid = int(pid_text)
    target = debugger.GetSelectedTarget()
    process = target.GetProcess()
    report = {'pid': pid, 'triple': target.GetTriple(), 'attached': process.GetProcessID() == pid,
              'state': int(process.GetState())}
    thread = process.GetSelectedThread()
    if process.GetState() == lldb.eStateStopped and thread.IsValid():
        report['stopReason'] = thread.GetStopDescription(512)
        report['threadId'] = thread.GetThreadID()
        report['frames'] = []
        for frame in list(thread)[:24]:
            address = frame.GetPCAddress()
            image = address.GetModule()
            base = image.GetObjectFileHeaderAddress().GetLoadAddress(target) if image.IsValid() else lldb.LLDB_INVALID_ADDRESS
            pc = frame.GetPC()
            report['frames'].append({
                'pc': pc,
                'module': image.GetFileSpec().GetFilename() if image.IsValid() else None,
                'uuid': image.GetUUIDString() if image.IsValid() else None,
                'offset': pc - base if base != lldb.LLDB_INVALID_ADDRESS and pc >= base else None,
                'function': frame.GetFunctionName(),
            })
    Path(output_path).write_text(json.dumps(report, indent=2) + '\n')


def __lldb_init_module(debugger, _):
    debugger.HandleCommand('command script add -f mac_lldb_watch.snapshot studio-snapshot')
