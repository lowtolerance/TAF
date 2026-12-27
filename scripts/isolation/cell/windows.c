// PID 1 inside a disposable Windows container. Deny child creation before
// loading JS. The external supervisor also bounds container lifetime.
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <string.h>

int main(int argc, char **argv) {
    int hosted=argc==2 && strcmp(argv[1],"hosted")==0;
    STARTUPINFOW startup={0};
    PROCESS_INFORMATION child={0};
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits={0};
    limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    limits.BasicLimitInformation.ActiveProcessLimit=hosted?12:1;
    HANDLE job=CreateJobObjectW(NULL,NULL);
    if (!job || !SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits))) return 61;
    startup.cb=sizeof(startup);
    WCHAR command[]=L"C:\\sdk\\node.exe --max-old-space-size=192 --max-semi-space-size=8 run.mjs";
    WCHAR author[]=L"C:\\sdk\\node.exe --max-old-space-size=256 author.mjs";
    if (!CreateProcessW(L"C:\\sdk\\node.exe",hosted?author:command,NULL,NULL,FALSE,
            CREATE_SUSPENDED,NULL,L"C:\\sdk",
            &startup,&child)) return 62;
    if (!AssignProcessToJobObject(job,child.hProcess) || ResumeThread(child.hThread)!=1) {
        TerminateProcess(child.hProcess,66);
        return 66;
    }
    CloseHandle(child.hThread);
    DWORD result=63;
    DWORD wait=WaitForSingleObject(child.hProcess,hosted?120000:argc>1?2000:15000);
    if (wait==WAIT_TIMEOUT) {
        if (TerminateProcess(child.hProcess,124) &&
            WaitForSingleObject(child.hProcess,5000)==WAIT_OBJECT_0) result=124;
    } else if (wait==WAIT_OBJECT_0) {
        if (!GetExitCodeProcess(child.hProcess,&result)) result=64;
        if (result==124) result=65;
    }
    CloseHandle(child.hProcess);
    CloseHandle(job);
    return (int)result;
}
