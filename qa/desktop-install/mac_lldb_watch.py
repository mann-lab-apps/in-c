"""Record the faulting selected thread in an LLDB batch session."""
from pathlib import Path
import json
import shlex
import time

import lldb


def describe(target, process, pid):
    report = {'pid': pid, 'triple': target.GetTriple(), 'attached': process.GetProcessID() == pid,
              'state': int(process.GetState())}
    thread = process.GetSelectedThread()
    if process.GetState() in (lldb.eStateStopped, lldb.eStateCrashed) and thread.IsValid():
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
    return report


def snapshot(debugger, command, result, _):
    pid_text, output_path = shlex.split(command)
    target = debugger.GetSelectedTarget()
    report = describe(target, target.GetProcess(), int(pid_text))
    Path(output_path).write_text(json.dumps(report, indent=2) + '\n')


def observe(debugger, command, result, _):
    pid_text, ready_path, output_path = shlex.split(command)
    pid = int(pid_text)
    ready, output = Path(ready_path), Path(output_path)
    timing = output.with_name('renderer-lldb-timing.jsonl')
    started = time.monotonic()

    def mark(phase, **fields):
        with timing.open('a') as stream:
            stream.write(json.dumps({'phase': phase, 'ms': (time.monotonic() - started) * 1000,
                                     'unixMs': time.time_ns() // 1000000, **fields}) + '\n')

    debugger.SetAsync(False)
    target = debugger.CreateTargetWithFileAndArch('', 'x86_64')
    listener = lldb.SBListener('studio-renderer-observer')
    failure = lldb.SBError()
    mark('attach-requested', pid=pid)
    process = target.AttachToProcessWithID(listener, pid, failure)
    if not failure.Success():
        mark('attach-failed', error=str(failure))
        return
    mark('attached', pid=process.GetProcessID(), triple=target.GetTriple())
    debugger.HandleCommand('process handle SIGTRAP -s true -n true -p true')

    # Discard the stop event from attachment, then watch resumed events explicitly.
    event = lldb.SBEvent()
    while listener.GetNextEvent(event):
        pass
    debugger.SetAsync(True)
    resume = process.Continue()
    if not resume.Success():
        mark('resume-failed', error=str(resume))
        process.Detach()
        return

    try:
        until = time.monotonic() + 105
        while time.monotonic() < until:
            if not listener.WaitForEvent(1, event) or not lldb.SBProcess.EventIsProcessEvent(event):
                continue
            state = lldb.SBProcess.GetStateFromEvent(event)
            if state == lldb.eStateRunning and not ready.exists():
                mark('running')
                ready.touch()
            elif state in (lldb.eStateStopped, lldb.eStateCrashed, lldb.eStateExited):
                mark('observation-finished', state=int(state))
                report = describe(target, process, pid)
                report['observedAtUnixMs'] = time.time_ns() // 1000000
                output.write_text(json.dumps(report, indent=2) + '\n')
                return
        mark('observation-timeout')
    finally:
        if process.GetState() in (lldb.eStateRunning, lldb.eStateStopped, lldb.eStateCrashed, lldb.eStateSuspended):
            process.Detach()


def __lldb_init_module(debugger, _):
    debugger.HandleCommand('command script add -f mac_lldb_watch.snapshot studio-snapshot')
    debugger.HandleCommand('command script add -f mac_lldb_watch.observe studio-observe')
