// PID 1 inside a disposable Windows container. Deny child creation before
// loading JS. The external supervisor also bounds container lifetime.
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#ifndef PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY
#define PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY 0x2000E
#endif

int main(int argc, char **argv) {
    (void)argv;
    STARTUPINFOEXW startup={0};
    PROCESS_INFORMATION child={0};
    SIZE_T bytes=0;
    DWORD policy=1; // PROCESS_CREATION_CHILD_PROCESS_RESTRICTED
    startup.StartupInfo.cb=sizeof(startup);
    InitializeProcThreadAttributeList(NULL,1,0,&bytes);
    startup.lpAttributeList=HeapAlloc(GetProcessHeap(),0,bytes);
    if (!startup.lpAttributeList ||
        !InitializeProcThreadAttributeList(startup.lpAttributeList,1,0,&bytes) ||
        !UpdateProcThreadAttribute(startup.lpAttributeList,0,
            PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY,&policy,sizeof(policy),NULL,NULL)) return 61;
    WCHAR command[]=L"C:\\sdk\\node.exe --max-old-space-size=192 run.mjs";
    if (!CreateProcessW(L"C:\\sdk\\node.exe",command,NULL,NULL,FALSE,
            EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW,NULL,L"C:\\sdk",
            &startup.StartupInfo,&child)) return 62;
    DeleteProcThreadAttributeList(startup.lpAttributeList);
    HeapFree(GetProcessHeap(),0,startup.lpAttributeList);
    CloseHandle(child.hThread);
    DWORD result=63;
    DWORD wait=WaitForSingleObject(child.hProcess,argc>1?2000:15000);
    if (wait==WAIT_TIMEOUT) {
        if (TerminateProcess(child.hProcess,124) &&
            WaitForSingleObject(child.hProcess,5000)==WAIT_OBJECT_0) result=124;
    } else if (wait==WAIT_OBJECT_0) {
        if (!GetExitCodeProcess(child.hProcess,&result)) result=64;
        if (result==124) result=65;
    }
    CloseHandle(child.hProcess);
    return (int)result;
}
