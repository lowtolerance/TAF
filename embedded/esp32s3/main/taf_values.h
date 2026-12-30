#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// Compact UTF-8 storage. Inputs are validated by the compiler or JSON reader.
enum { PV_BYTES=160 };
typedef struct { char data[PV_BYTES+1]; } pv_string;
static inline unsigned pv_next(const char **src) {
    const unsigned char *p=(const unsigned char *)*src;
    unsigned c=*p++;
    if (c>=128) {
        int n=c<224?1:c<240?2:3;
        c&=127u>>(n+1);
        while (n--) c=(c<<6)|(*p++&63);
    }
    *src=(const char *)p;
    return c;
}
static inline int pv_len(const char *s) {
    int n=0;
    while (*s) { pv_next(&s); n++; }
    return n;
}
static inline unsigned pv_put(char *out,unsigned left,unsigned c) {
    unsigned n=c<128?1:c<2048?2:c<65536?3:4;
    if (left<n) return 0;
    for (unsigned j=n-1;j;j--) { out[j]=(char)(128|(c&63)); c>>=6; }
    out[0]=(char)(c|(n==1?0:n==2?192:n==3?224:240));
    return n;
}
static inline unsigned pv_copy(char *out,unsigned used,const char *s,size_t bytes) {
    if (bytes>PV_BYTES-used) {
        bytes=PV_BYTES-used;
        while (bytes && ((unsigned char)s[bytes]&192)==128) bytes--;
    }
    memcpy(out+used,s,bytes);
    out[used+bytes]=0;
    return used+bytes;
}
static inline pv_string pv_slice(const char *src,unsigned start,unsigned end) {
    pv_string out;
    unsigned i=0;
    while (*src && i<start) { pv_next(&src); i++; }
    const char *p=src;
    while (*p && i<end) { pv_next(&p); i++; }
    pv_copy(out.data,0,src,p-src);
    return out;
}
static inline pv_string pv_join(const char *a,const char *b) {
    pv_string out;
    unsigned n=pv_copy(out.data,0,a,strlen(a));
    pv_copy(out.data,n,b,strlen(b));
    return out;
}
static inline pv_string pv_replace(const char *a,const char *find,const char *sub) {
    const char *p=strstr(a,find);
    if (!p) return pv_slice(a,0,PV_BYTES);
    pv_string out;
    unsigned n=pv_copy(out.data,0,a,p-a);
    unsigned end=pv_copy(out.data,n,sub,strlen(sub));
    p+=strlen(find);
    if (end-n==strlen(sub)) pv_copy(out.data,end,p,strlen(p));
    return out;
}
static inline pv_string pv_trim(const char *a) {
    while (*a==' ') a++;
    size_t n=strlen(a);
    while (n && a[n-1]==' ') n--;
    pv_string out;
    pv_copy(out.data,0,a,n);
    return out;
}
static inline pv_string pv_case(const char *a,bool upper) {
    pv_string out;
    unsigned used=0;
    while (*a) {
        unsigned c=pv_next(&a);
        unsigned base=upper?c-32:c;
        if ((base>=65&&base<=90)||(base>=192&&base<=214)||(base>=216&&base<=222)||
            (base>=913&&base<=929)||(base>=931&&base<=939)||(base>=1040&&base<=1071))
            c=upper?base:base+32;
        used+=pv_put(out.data+used,PV_BYTES-used,c);
    }
    out.data[used]=0;
    return out;
}
static inline bool pv_ends(const char *a,const char *suffix) {
    size_t n=strlen(a),m=strlen(suffix);
    return n>=m && !strcmp(a+n-m,suffix);
}
static inline bool pv_starts(const char *a,const char *prefix) {
    return !strncmp(a,prefix,strlen(prefix));
}

// Four fractional digits. The largest intermediate product fits int64_t.
static inline int pv_ratio(int64_t n,int64_t d) {
    if (!d) return 0;
    bool negative=(n<0)!=(d<0);
    if (n<0) n=-n;
    if (d<0) d=-d;
    int64_t v=(n+d/2)/d;
    if (v>99999999) v=99999999;
    return negative?-(int)v:(int)v;
}
static inline int pv_op(int a,char op,int b) {
    switch (op) {
    case '+': return pv_ratio(a+b,1);
    case '-': return pv_ratio(a-b,1);
    case '*': return pv_ratio((int64_t)a*b,10000);
    default: return pv_ratio((int64_t)a*10000,b);
    }
}
static inline pv_string pv_fixed(int value,unsigned digits) {
    pv_string out={{0}};
    unsigned scale=1;
    for (unsigned i=0;i<digits;i++) scale*=10;
    int units=pv_ratio(value,10000/scale);
    int used=snprintf(out.data,sizeof out.data,"%s%u",units<0?"-":"",
                      (unsigned)(units<0?-units:units)/scale);
    if (digits) {
        if (units<0) units=-units;
        out.data[used++]='.';
        for (unsigned i=digits;i;i--) {
            out.data[used+i-1]='0'+units%10;
            units/=10;
        }
    }
    return out;
}
// E15's projection has already validated and rounded this to four places.
static inline int pv_read(const char *s) {
    int value=0;
    bool neg=*s=='-';
    for (;*s;s++) if (*s>='0' && *s<='9') value=value*10+(*s-'0');
    return neg?-value:value;
}
