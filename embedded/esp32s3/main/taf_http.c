// Two fixed HTTP/1.x GET slots for the local companion. Called only by the UI
// owner. One nonblocking socket operation per phase, with a shell deadline.
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
typedef SOCKET handle;
#define BAD INVALID_SOCKET
#define release_socket closesocket
#define same _strnicmp
static int pending(void) {
    int e=WSAGetLastError();
    return e==WSAEWOULDBLOCK || e==WSAEINPROGRESS;
}
static int nonblocking(handle fd) {
    u_long on=1;
    return ioctlsocket(fd,FIONBIO,&on);
}
#else
#include <errno.h>
#include <fcntl.h>
#include <strings.h>
#include <unistd.h>
#ifdef ESP_PLATFORM
#include "lwip/sockets.h"
#else
#include <arpa/inet.h>
#include <sys/socket.h>
#include <sys/select.h>
#endif
typedef int handle;
#define BAD (-1)
#define release_socket close
#define same strncasecmp
static int pending(void) { return errno==EINPROGRESS || errno==EAGAIN || errno==EWOULDBLOCK; }
static int nonblocking(handle fd) { return fcntl(fd,F_SETFL,O_NONBLOCK); }
#endif

#ifdef ESP_PLATFORM
#define PEER "192.168.4.2"
static const unsigned port=8787;
#else
#define PEER "127.0.0.1"
unsigned taf_test_port;
#define port taf_test_port
#endif

typedef struct {
    handle fd;
    enum { IDLE, CONNECTING, WRITING, READING } phase;
    int used, length;
    char bytes[1024];
} transfer;

static int finish(transfer *t,int value) {
    if (t->phase!=IDLE) release_socket(t->fd);
    t->phase=IDLE;
    return value;
}

static int decimal(const char *p,int n) {
    int v=0;
    for (int i=0;i<n;i++) {
        if (p[i]<'0'||p[i]>'9') return -1;
        v=v*10+p[i]-'0';
    }
    return v;
}
static int parse(transfer *t) {
    char *p=t->bytes,*end=strstr(p,"\r\n\r\n");
    if (!end) return INT_MIN;
    if (end-p<12 || (strncmp(p,"HTTP/1.1 ",9)&&strncmp(p,"HTTP/1.0 ",9)) ||
        (p[12]!=' '&&p[12]!='\r')) return -1;
    int code=decimal(p+9,3);
    if (code!=200) return code>=100 ? -code-1 : -1;
    int length=0;
    for (p=strstr(p,"\r\n")+2;p<end;) {
        char *next=strstr(p,"\r\n");
        if (!next || !memchr(p,':',next-p) || *p==' ' || *p=='\t' ||
            !same(p,"Transfer-Encoding:",18) || !same(p,"Content-Encoding:",17)) return -1;
        if (!same(p,"Content-Length:",15)) {
            p+=15;
            while (p<next && (*p==' '||*p=='\t')) ++p;
            if (length || next-p!=1 || *p<'1' || *p>'4') return -1;
            length=*p-'0';
        }
        p=next+2;
    }
    if (!length) return -1;
    int have=t->used-(int)(end+4-t->bytes);
    if (have<length) return INT_MIN;
    return have==length ? decimal(end+4,length) : -1;
}

int taf_http(unsigned slot,const char *path) {
    static transfer slots[2];
    if (slot>=2) return -1;
    transfer *t=&slots[slot];
    if (path) {
        finish(t,-1);
        if (!*path) return -1;
        t->length=snprintf(t->bytes,sizeof t->bytes,
            "GET %s HTTP/1.0\r\nHost: " PEER ":%u\r\nConnection: close\r\n\r\n",path,port);
        if (t->length<=0 || t->length>=(int)sizeof t->bytes) return -1;
        t->used=0;
        t->fd=socket(AF_INET,SOCK_STREAM,0);
        if (t->fd==BAD) return -1;
        t->phase=CONNECTING;
#ifndef _WIN32
        if (t->fd>=FD_SETSIZE) return finish(t,-1);
#endif
        if (nonblocking(t->fd)) return finish(t,-1);
        struct sockaddr_in addr={.sin_family=AF_INET,.sin_port=htons(port)};
        addr.sin_addr.s_addr=inet_addr(PEER);
        if (connect(t->fd,(struct sockaddr *)&addr,sizeof addr) && !pending()) return finish(t,-1);
        return INT_MIN;
    }
    if (t->phase==IDLE) return -1;
    if (t->phase==CONNECTING) {
        fd_set ready,errors;
        FD_ZERO(&ready);
        FD_SET(t->fd,&ready);
        errors=ready;
        struct timeval wait={0,0};
        int rc=select((int)t->fd+1,NULL,&ready,&errors,&wait);
        if (!rc) return INT_MIN;
        if (rc<0 || FD_ISSET(t->fd,&errors)) return finish(t,-1);
        int err=0;
        socklen_t len=sizeof err;
        if (getsockopt(t->fd,SOL_SOCKET,SO_ERROR,(void *)&err,&len)||err) return finish(t,-1);
        t->phase=WRITING;
    }
    if (t->phase==WRITING) {
        int flags=0;
#ifdef MSG_NOSIGNAL
        flags=MSG_NOSIGNAL;
#endif
        int n=send(t->fd,t->bytes+t->used,t->length-t->used,flags);
        if (n<0 && pending()) return INT_MIN;
        if (n<=0) return finish(t,-1);
        t->used+=n;
        if (t->used==t->length) { t->phase=READING; t->used=0; }
        return INT_MIN;
    }
    int n=recv(t->fd,t->bytes+t->used,sizeof t->bytes-1-t->used,0);
    if (n<0 && pending()) return INT_MIN;
    if (n<=0 || memchr(t->bytes+t->used,0,n)) return finish(t,-1);
    t->used+=n;
    t->bytes[t->used]=0;
    int result=parse(t);
    if (result==INT_MIN && t->used==(int)sizeof t->bytes-1) result=-1;
    return result==INT_MIN ? result : finish(t,result);
}
