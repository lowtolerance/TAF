using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;

public static class Container {
    [StructLayout(LayoutKind.Sequential)]
    struct Capabilities { public IntPtr Sid, List; public uint Count, Reserved; }
    [StructLayout(LayoutKind.Sequential)]
    struct Startup {
        public int Size;
        public IntPtr Reserved,Desktop,Title;
        public uint X,Y,Width,Height,Cols,Rows,Fill,Flags;
        public ushort Show,Bytes;
        public IntPtr Reserved2,Input,Output,Error,Attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr Process, Thread; public uint Id,ThreadId; }

    [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,uint count,out IntPtr sid);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll")]
    static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list,int flags,IntPtr key,IntPtr data,IntPtr size,IntPtr old,IntPtr length);
    [DllImport("kernel32.dll")]
    static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
    static extern bool CreateProcessW(string exe,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,
        IntPtr env,string cwd,ref Startup startup,out ProcessInfo info);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetExitCodeProcess(IntPtr handle,out uint code);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool TerminateProcess(IntPtr handle,uint code);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    static IntPtr sid;
    static string name="TAF.Cell."+Guid.NewGuid().ToString("N");
    static void Require(bool ok) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    public static string Create() {
        Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name,name,name,IntPtr.Zero,0,out sid));
        return new SecurityIdentifier(sid).Value;
    }
    public static void Remove() {
        FreeSid(sid);
        Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(name));
    }
    public static uint Run(string root, uint timeout) {
        // No network capabilities, inherited handles, command shell or children.
        var caps=new Capabilities { Sid=sid };
        var size=IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size);
        var list=Marshal.AllocHGlobal(size);
        var data=Marshal.AllocHGlobal(Marshal.SizeOf(caps));
        var policy=Marshal.AllocHGlobal(4);
        bool initialized=false;
        try {
            Require(initialized=InitializeProcThreadAttributeList(list,2,0,ref size));
            Marshal.StructureToPtr(caps,data,false);
            Marshal.WriteInt32(policy,1); // PROCESS_CREATION_CHILD_PROCESS_RESTRICTED
            Require(UpdateProcThreadAttribute(list,0,(IntPtr)0x20009,data,(IntPtr)Marshal.SizeOf(caps),IntPtr.Zero,IntPtr.Zero));
            Require(UpdateProcThreadAttribute(list,0,(IntPtr)0x2000e,policy,(IntPtr)4,IntPtr.Zero,IntPtr.Zero));
            var startup=new Startup { Size=Marshal.SizeOf(typeof(Startup)), Attributes=list };
            string exe=System.IO.Path.Combine(root,"node.exe");
            ProcessInfo info;
            Require(CreateProcessW(exe,new StringBuilder("\""+exe+"\" --max-old-space-size=192 run.mjs"),
                IntPtr.Zero,IntPtr.Zero,false,0x08080000,IntPtr.Zero,root,ref startup,out info));
            try {
                uint wait=WaitForSingleObject(info.Process,timeout);
                if (wait==258) {
                    Require(TerminateProcess(info.Process,124));
                    Require(WaitForSingleObject(info.Process,5000)==0);
                    return 0xffffffff;
                }
                Require(wait==0);
                uint code;
                Require(GetExitCodeProcess(info.Process,out code));
                return code;
            } finally { CloseHandle(info.Thread); CloseHandle(info.Process); }
        } finally {
            if (initialized) DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(list); Marshal.FreeHGlobal(data); Marshal.FreeHGlobal(policy);
        }
    }
}
