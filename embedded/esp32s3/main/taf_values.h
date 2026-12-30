#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// Values own their text. Nested expressions and sibling template arguments
// must not alias one shared formatting buffer.
typedef struct { char data[41]; } pv_string;
static inline pv_string pv_slice(const char *src,unsigned start,unsigned end) {
    pv_string out={{0}};
    size_t len=strlen(src);
    if (end>len) end=len;
    if (end>start) memcpy(out.data,src+start,end-start);
    return out;
}
static inline pv_string pv_join(const char *a,const char *b) {
    pv_string out=pv_slice(a,0,40);
    size_t n=strlen(out.data),m=strlen(b);
    memcpy(out.data+n,b,m>40-n?40-n:m);
    return out;
}
static inline pv_string pv_replace(const char *a,const char *find,const char *sub) {
    const char *p=strstr(a,find);
    if (!p) return pv_slice(a,0,40);
    pv_string prefix=pv_slice(a,0,(unsigned)(p-a));
    pv_string head=pv_join(prefix.data,sub);
    return pv_join(head.data,p+strlen(find));
}
static inline pv_string pv_trim(const char *a) {
    while (*a==' ') a++;
    size_t n=strlen(a);
    while (n && a[n-1]==' ') n--;
    return pv_slice(a,0,(unsigned)n);
}
static inline pv_string pv_case(const char *a,bool upper) {
    pv_string out=pv_slice(a,0,40);
    for (char *p=out.data;*p;p++) {
        if (upper && *p>='a' && *p<='z') *p-=32;
        if (!upper && *p>='A' && *p<='Z') *p+=32;
    }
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
