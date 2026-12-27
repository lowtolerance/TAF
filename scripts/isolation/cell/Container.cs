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
    [StructLayout(LayoutKind.Sequential)]
    struct Security { public int Length; public IntPtr Descriptor; public int Inherit; }
    [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl,uint version,out IntPtr descriptor,IntPtr size);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CreateWindowStationW(string name,uint flags,uint access,ref Security security);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CreateDesktopW(string name,IntPtr device,IntPtr mode,uint flags,uint access,ref Security security);
    [DllImport("user32.dll",SetLastError=true)]
    static extern bool SetProcessWindowStation(IntPtr station);
    [DllImport("user32.dll")]
    static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll")]
    static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")]
    static extern bool CloseWindowStation(IntPtr station);
    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr memory);

    // Node initializes USER32 even on noninteractive service runners.
    // Never grant the container access to the operator's desktop.
    static IntPtr station,desktop;
    [DllImport("advapi32.dll",SetLastError=true)]
    static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
    [DllImport("advapi32.dll",SetLastError=true)]
    static extern bool GetTokenInformation(IntPtr token,int type,IntPtr data,int size,out int used);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint ResumeThread(IntPtr thread);

    // Verify the effective token before the first instruction of the child.
    static void VerifyToken(IntPtr process) {
        IntPtr token;
        Require(OpenProcessToken(process,8,out token));
        var data=Marshal.AllocHGlobal(4096);
        try {
            const int IsAppContainer=29,CapabilitiesInfo=30,ContainerSid=31;
            int used;
            Require(GetTokenInformation(token,IsAppContainer,data,4096,out used));
            if (Marshal.ReadInt32(data)!=1) throw new InvalidOperationException("Not an AppContainer");
            Require(GetTokenInformation(token,CapabilitiesInfo,data,4096,out used));
            if (Marshal.ReadInt32(data)!=0) throw new InvalidOperationException("Unexpected capability");
            Require(GetTokenInformation(token,ContainerSid,data,4096,out used));
            if (!new SecurityIdentifier(sid).Equals(new SecurityIdentifier(Marshal.ReadIntPtr(data))))
                throw new InvalidOperationException("Wrong AppContainer identity");
        } finally {
            Marshal.FreeHGlobal(data);
            CloseHandle(token);
        }
    }
    static void CreatePrivateDesktop() {
        var security=new Security { Length=Marshal.SizeOf(typeof(Security)) };
        using var identity=WindowsIdentity.GetCurrent();
        // Match Windows low-integrity USER32 access on these two new,
        // noninteractive objects only. The files retain a per-profile ACL.
        string Acl(string mask) => "D:P(A;;GA;;;SY)(A;;GA;;;"+identity.User.Value+
            ")(A;;GA;;;"+new SecurityIdentifier(sid).Value+")(A;;GA;;;RC)"+
            "(A;;"+mask+";;;AC)(A;;"+mask+";;;S-1-15-2-2)S:(ML;;NW;;;LW)";
        string acl=Acl("0x20327");
        Require(ConvertStringSecurityDescriptorToSecurityDescriptorW(acl,1,out security.Descriptor,IntPtr.Zero));
        try {
            var previous=GetProcessWindowStation();
            station=CreateWindowStationW(name,1,0xf037f,ref security);
            Require(station!=IntPtr.Zero);
            LocalFree(security.Descriptor);
            security.Descriptor=IntPtr.Zero;
            Require(ConvertStringSecurityDescriptorToSecurityDescriptorW(Acl("0xf00ff"),1,out security.Descriptor,IntPtr.Zero));
            Require(SetProcessWindowStation(station));
            try {
                desktop=CreateDesktopW("Default",IntPtr.Zero,IntPtr.Zero,0,0xf01ff,ref security);
                Require(desktop!=IntPtr.Zero);
            } finally { Require(SetProcessWindowStation(previous)); }
        } finally { LocalFree(security.Descriptor); }
    }
    static string name="TAF.Cell."+Guid.NewGuid().ToString("N");
    static void Require(bool ok) {
        if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    public static string Create() {
        Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name,name,name,IntPtr.Zero,0,out sid));
        return new SecurityIdentifier(sid).Value;
    }
    public static void Remove() {
        if (desktop!=IntPtr.Zero) CloseDesktop(desktop);
        if (station!=IntPtr.Zero) CloseWindowStation(station);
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
            CreatePrivateDesktop();
            var startup=new Startup { Size=Marshal.SizeOf(typeof(Startup)), Attributes=list, Desktop=Marshal.StringToHGlobalUni(name+@"\Default") };
            string exe=System.IO.Path.Combine(root,"node.exe");
            ProcessInfo info;
            try {
                Require(CreateProcessW(exe,new StringBuilder("\""+exe+"\" --preserve-symlinks --preserve-symlinks-main --max-old-space-size=192 run.mjs"),
                    IntPtr.Zero,IntPtr.Zero,false,0x08080004,IntPtr.Zero,root,ref startup,out info));
            } finally { Marshal.FreeHGlobal(startup.Desktop); }
            try {
                VerifyToken(info.Process);
                Require(ResumeThread(info.Thread)==1);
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
            } catch {
                TerminateProcess(info.Process,125);
                WaitForSingleObject(info.Process,5000);
                throw;
            } finally { CloseHandle(info.Thread); CloseHandle(info.Process); }
        } finally {
            if (initialized) DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(list); Marshal.FreeHGlobal(data); Marshal.FreeHGlobal(policy);
        }
    }
}
