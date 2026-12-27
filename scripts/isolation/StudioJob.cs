using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class StudioJob {
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr Minimum, Maximum;
        public uint Processes;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
        public ulong Reads, Writes, Others, ReadBytes, WrittenBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Cpu { public uint Flags, Rate; }

    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int type, ref Limits value, int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int type, ref Cpu value, int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int type, out Limits value, int length, IntPtr used);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int type, out Cpu value, int length, IntPtr used);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    static void Require(bool ok) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    public static void Enter() {
        const int Extended=9, RateControl=15;
        const uint KillOnClose=0x2000, JobMemory=0x200, ActiveProcess=8;
        var job=CreateJobObjectW(IntPtr.Zero,IntPtr.Zero);
        Require(job!=IntPtr.Zero);
        var limits=new Limits { Flags=KillOnClose|JobMemory|ActiveProcess,
            Processes=16, JobMemory=new UIntPtr(1536u*1024*1024) };
        var cpu=new Cpu { Flags=5, Rate=5000 }; // ENABLE | HARD_CAP
        int bytes=Marshal.SizeOf(limits), size=Marshal.SizeOf(cpu);
        Require(SetInformationJobObject(job,Extended,ref limits,bytes));
        Require(SetInformationJobObject(job,RateControl,ref cpu,size));
        Require(AssignProcessToJobObject(job,new IntPtr(-1)));
        Limits read; Cpu rate;
        Require(QueryInformationJobObject(job,Extended,out read,bytes,IntPtr.Zero));
        Require(QueryInformationJobObject(job,RateControl,out rate,size,IntPtr.Zero));
        if ((read.Flags & limits.Flags)!=limits.Flags || read.Processes!=limits.Processes ||
            read.JobMemory!=limits.JobMemory || rate.Flags!=cpu.Flags || rate.Rate!=cpu.Rate)
            throw new InvalidOperationException("Incomplete Studio job limits");
        Console.Error.WriteLine("Verified Studio Job Object: 1536 MiB, 16 processes, 50% hard CPU cap, kill on close.");
    }
}
