param([int]$AppPid, [string]$Executable,
    [ValidateSet('Check','Switch','Hangul','G','K','Enter','Escape','Resize')][string]$Key,
    [int]$Width)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64') { throw 'Use the isolated Windows QA runner.' }
$app = Get-Process -Id $AppPid
if ($app.Path -ne $Executable -or $app.SessionId -eq 0 -or $app.SessionId -ne (Get-Process -Id $PID).SessionId) {
    throw 'The target must be the owned packaged app in this interactive session.'
}
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;

public static class StudioKeyboard {
    [StructLayout(LayoutKind.Sequential)] struct Key {
        public ushort virtualKey, scan;
        public uint flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Explicit, Size=32)] struct Payload { [FieldOffset(0)] public Key key; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint type; public Payload payload; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect {
        public int left, top, right, bottom;
    }
    [DllImport("user32.dll", SetLastError=true)] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", SetLastError=true)] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint count, Input[] inputs, int size);
    static Input Event(ushort key, bool up) {
        return new Input { type=1, payload=new Payload { key=new Key { virtualKey=key, flags=up ? 2u : 0u } } };
    }
    public static Rect Resize(IntPtr hwnd, uint pid, int width) {
        uint actual;
        GetWindowThreadProcessId(hwnd, out actual);
        if (actual != pid || (width != 960 && width != 1400))
            throw new InvalidOperationException("Resize needs the owned app window and a planned width.");
        if (!SetWindowPos(hwnd, IntPtr.Zero, 0, 0, width, 850, 0x14)) throw new Win32Exception();
        Rect rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Win32Exception();
        return rect;
    }
    public static string Send(IntPtr hwnd, uint pid, ushort key, bool switchLayout) {
        SetForegroundWindow(hwnd);
        Thread.Sleep(120);
        uint actual;
        uint thread = GetWindowThreadProcessId(GetForegroundWindow(), out actual);
        if (pid != actual) throw new InvalidOperationException("The owned app is not foreground.");
        long layout = GetKeyboardLayout(thread).ToInt64() & 0xffff;
        if (key != 0 && !switchLayout && layout != 0x0412) throw new InvalidOperationException("Foreground layout is not Korean.");
        if (key != 0) {
            Input[] inputs = switchLayout
                ? new[] { Event(0x5b, false), Event(0x20, false), Event(0x20, true), Event(0x5b, true) }
                : new[] { Event(key, false), Event(key, true) };
            if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
                throw new Win32Exception();
        }
        return layout.ToString("x4");
    }
}
'@
if ($Key -eq 'Resize') {
    $rect = [StudioKeyboard]::Resize($app.MainWindowHandle, $AppPid, $Width)
    @{ owner = $AppPid; width = $rect.right - $rect.left; height = $rect.bottom - $rect.top } | ConvertTo-Json -Compress
    return
}
$code = @{Check=0; Switch=0x20; Hangul=0x15; G=0x47; K=0x4b; Enter=0x0d; Escape=0x1b}[$Key]
$layout = [StudioKeyboard]::Send($app.MainWindowHandle, $AppPid, $code, ($Key -eq 'Switch'))
@{ owner = $AppPid; layout = $layout; key = $Key } | ConvertTo-Json -Compress
