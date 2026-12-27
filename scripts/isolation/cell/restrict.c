// Keep Node threads, deny separate processes. The systemd unit additionally
// pins the native syscall architecture and restricts namespaces and sockets.
#define _GNU_SOURCE
#include <errno.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sched.h>
#include <stddef.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

#if !defined(__x86_64__) || defined(__ILP32__)
#error "This policy is qualified only on Linux x86-64."
#endif
#define DENY(n) BPF_STMT(BPF_RET|BPF_K, SECCOMP_RET_ERRNO|(n))
#define MATCH(n) BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K, (n), 0, 1)

int main(void) {
    struct sock_filter rules[] = {
        BPF_STMT(BPF_LD|BPF_W|BPF_ABS, offsetof(struct seccomp_data,nr)),
        MATCH(SYS_fork), DENY(EPERM),
        MATCH(SYS_vfork), DENY(EPERM),
        // glibc falls back to clone for thread creation.
        MATCH(SYS_clone3), DENY(ENOSYS),
        BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K, SYS_clone, 0, 3),
        BPF_STMT(BPF_LD|BPF_W|BPF_ABS, offsetof(struct seccomp_data,args[0])),
        BPF_JUMP(BPF_JMP|BPF_JSET|BPF_K, CLONE_THREAD, 1, 0),
        DENY(EPERM),
        BPF_STMT(BPF_RET|BPF_K, SECCOMP_RET_ALLOW)
    };
    struct sock_fprog filter = { sizeof(rules)/sizeof(rules[0]), rules };
    if (prctl(PR_SET_NO_NEW_PRIVS,1,0,0,0) ||
        prctl(PR_SET_SECCOMP,SECCOMP_MODE_FILTER,&filter)) return 51;
    char *args[]={"/sdk/node","--max-old-space-size=192","--max-semi-space-size=8","run.mjs",NULL};
    char *env[]={"LANG=C",NULL};
    execve(args[0],args,env);
    return 52;
}
