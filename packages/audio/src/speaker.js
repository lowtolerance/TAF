// Raw 16-bit stereo goes to a player the system already has, on its standard
// input. There is no native module to build and no temporary file.
import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const players = {
  'pw-cat':r => ['-p','--raw','--format','s16','--rate',r,'--channels','2','--latency','30ms','-'],
  pacat:r => ['--playback','--raw','--format=s16le','--rate='+r,'--channels=2','--latency-msec=40'],
  aplay:r => ['-q','-t','raw','-f','S16_LE','-r',r,'-c','2','--buffer-time=80000','-'],
  play:r => ['-q','-t','raw','-e','signed','-b','16','-L','-r',r,'-c','2','-'],
  ffplay:r => ['-nodisp','-loglevel','quiet','-fflags','nobuffer','-f','s16le','-ar',r,'-ch_layout','stereo','-i','-'],
};
export function findPlayer(platform = process.platform, path = process.env.PATH ?? '') {
  if (platform === 'win32') {
    const root = process.env.SystemRoot;
    if (!root || !isAbsolute(root)) return null;
    return {name:'Windows audio',windows:true,file:join(root,'System32','WindowsPowerShell','v1.0','powershell.exe')};
  }
  for (const name of Object.keys(players)) for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    try { accessSync(join(dir,name),constants.X_OK); return {name,file:join(dir,name)}; } catch { /* Try the next one. */ }
  }
  return null;
}
export function openPlayer(command, rate) {
  const options = {stdio:['pipe','ignore','ignore'],windowsHide:true};
  if (command.windows) return spawn(command.file,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(windows(rate),'utf16le').toString('base64')],options);
  return spawn(command.file,command.args ?? players[command.name]?.(String(rate)) ?? [],options);
}

// PowerShell can compile a few lines of C#, which reach waveOut directly.
const windows = rate => `Add-Type -TypeDefinition @'
using System; using System.IO; using System.Runtime.InteropServices; using System.Threading;
public static class TafAudio {
  [StructLayout(LayoutKind.Sequential,Pack=1)] struct Format { public short tag, channels; public int rate, bytes; public short align, bits, size; }
  [StructLayout(LayoutKind.Sequential)] struct Header { public IntPtr data; public int length, recorded; public IntPtr user; public int flags, loops; public IntPtr next, reserved; }
  [DllImport("winmm.dll")] static extern int waveOutOpen(out IntPtr h, int device, ref Format f, IntPtr callback, IntPtr user, int flags);
  [DllImport("winmm.dll")] static extern int waveOutPrepareHeader(IntPtr h, IntPtr header, int size);
  [DllImport("winmm.dll")] static extern int waveOutWrite(IntPtr h, IntPtr header, int size);
  [DllImport("winmm.dll")] static extern int waveOutReset(IntPtr h);
  [DllImport("winmm.dll")] static extern int waveOutClose(IntPtr h);
  public static void Run(int rate) {
    var f = new Format { tag = 1, channels = 2, rate = rate, bytes = rate*4, align = 4, bits = 16 };
    IntPtr h; if (waveOutOpen(out h,-1,ref f,IntPtr.Zero,IntPtr.Zero,0) != 0) Environment.Exit(2);
    const int count = 8; int size = rate/100*4, head = Marshal.SizeOf(typeof(Header)), flags = (int)Marshal.OffsetOf(typeof(Header),"flags");
    var buffer = new byte[size]; var headers = new IntPtr[count]; var used = new bool[count];
    for (int i = 0; i < count; i++) {
      var x = new Header { data = Marshal.AllocHGlobal(size), length = size };
      headers[i] = Marshal.AllocHGlobal(head); Marshal.StructureToPtr(x,headers[i],false);
      waveOutPrepareHeader(h,headers[i],head);
    }
    using (var input = Console.OpenStandardInput()) for (int n = 0;; n = (n+1)%count) {
      int got = 0, k; while (got < size && (k = input.Read(buffer,got,size-got)) > 0) got += k;
      if (got < size) break;
      while (used[n] && (Marshal.ReadInt32(headers[n],flags) & 1) == 0) Thread.Sleep(1);
      Marshal.Copy(buffer,0,Marshal.ReadIntPtr(headers[n]),size);
      waveOutWrite(h,headers[n],head); used[n] = true;
    }
    Thread.Sleep(100); waveOutReset(h); waveOutClose(h);
  }
}
'@
[TafAudio]::Run(${rate})
`;
