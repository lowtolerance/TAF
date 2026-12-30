// Validate the complete document while projecting one field. No JSON tree or
// dynamic allocation. The selector grammar is restricted to ASCII by JSX.
#include "taf_values.h"
#include <stdbool.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <math.h>

typedef struct { const char *p; int result; char kind; unsigned width; char *out; } reader;
static bool digit(char c) { return c>='0' && c<='9'; }
static char peek(reader *r) {
    while (*r->p && strchr(" \t\r\n",*r->p)) r->p++;
    return *r->p;
}
static bool take(reader *r,char c) {
    if (peek(r)!=c) return false;
    r->p++;
    return true;
}
static bool hex_unit(reader *r,unsigned *unit) {
    *unit=0;
    for (int j=0;j<4;j++) {
        char h=*r->p++;
        if (digit(h)) *unit=*unit*16+h-'0';
        else if (h>='a'&&h<='f') *unit=*unit*16+h-'a'+10;
        else if (h>='A'&&h<='F') *unit=*unit*16+h-'A'+10;
        else return false;
    }
    return true;
}
static bool string_token(reader *r,const char *key,size_t len,bool *match,bool copy) {
    if (!take(r,'"')) return false;
    size_t i=0;
    unsigned bytes=0;
    bool same=key!=NULL,full=false;
    while (*r->p!='"') {
        unsigned c=(unsigned char)*r->p++;
        if (c<32) return false;
        if (c=='\\') {
            c=(unsigned char)*r->p++;
            if (c=='u') {
                if (!hex_unit(r,&c)) return false;
                if (c>=0xd800 && c<=0xdbff) {
                    unsigned low;
                    if (r->p[0]!='\\'||r->p[1]!='u') return false;
                    r->p+=2;
                    if (!hex_unit(r,&low)||low<0xdc00||low>0xdfff) return false;
                    c=0x10000+((c-0xd800)<<10)+(low-0xdc00);
                } else if (c>=0xdc00 && c<=0xdfff) return false;
            } else if (!c || !strchr("\"\\/bfnrt",c)) return false;
            else if (c!='/' && c!='"' && c!=92) c='?';
        } else if (c>=128) {
            if (c<194 || c>244) return false;
            int n=c<224?1:c<240?2:3;
            unsigned first=(unsigned char)*r->p;
            if ((c==224&&first<160)||(c==237&&first>=160)||
                (c==240&&first<144)||(c==244&&first>=144)) return false;
            c&=127u>>(n+1);
            while (n--) {
                unsigned b=(unsigned char)*r->p++;
                if ((b&192)!=128) return false;
                c=(c<<6)|(b&63);
            }
        }
        if (copy && !full && i<r->width) {
            if (c<32||(c>=127&&c<=159)||(c>=0x2028&&c<=0x202e)||(c>=0x2066&&c<=0x2069)) c='?';
            unsigned written=pv_put(r->out+bytes,PV_BYTES-bytes,c);
            if (!written) full=true;
            bytes+=written;
        }
        if (same && (i>=len || c!=(unsigned char)key[i])) same=false;
        i++;
    }
    r->p++;
    if (copy) { r->out[bytes]=0; r->result=1; }
    if (match) *match=same && i==len;
    return true;
}
static bool number(reader *r,bool wanted) {
    const char *start=r->p;
    if (*r->p=='-') r->p++;
    if (!digit(*r->p)) return false;
    if (*r->p=='0') r->p++;
    else while (digit(*r->p)) r->p++;
    if (*r->p=='.') {
        r->p++;
        if (!digit(*r->p)) return false;
        while (digit(*r->p)) r->p++;
    }
    if (*r->p=='e'||*r->p=='E') {
        r->p++;
        if (*r->p=='-'||*r->p=='+') r->p++;
        if (!digit(*r->p)) return false;
        while (digit(*r->p)) r->p++;
    }
    if (wanted) {
        double n=strtod(start,NULL);
        if (r->kind=='d') {
            unsigned scale=1;
            for (unsigned i=0;i<r->width;i++) scale*=10;
            double scaled=fabs(n)*scale;
            if (!(scaled<10000*scale)) return true;
            unsigned units=(unsigned)scaled;
            if (scaled-units>=0.5) units++;
            if (units>=10000*scale) return true;
            int used=snprintf(r->out,41,"%s%u",n<0 && units?"-":"",units/scale);
            if (r->width) {
                r->out[used++]='.';
                for (unsigned i=r->width;i>0;i--) {
                    r->out[used+i-1]='0'+units%10;
                    units/=10;
                }
                r->out[used+r->width]=0;
            }
            r->result=1;
        } else if (!r->kind && n>=0 && n<=9999 && n==(int)n) r->result=(int)n;
    }
    return true;
}
static bool value(reader *r,const char *path,unsigned depth) {
    char c=peek(r);
    bool wanted=path && !*path;
    if (path) r->result=-1;
    if (c=='{'||c=='[') {
        if (depth>=12) return false;
        r->p++;
        char close=c=='{'?'}':']';
        bool count=wanted && c=='[' && r->kind=='a';
        if (take(r,close)) {
            if (count) { strcpy(r->out,"0"); r->result=1; }
            return true;
        }
        const char *dot=path?strchr(path,'.'):NULL;
        size_t len=dot?(size_t)(dot-path):path?strlen(path):0;
        unsigned index=0;
        do {
            bool match=false;
            if (c=='{') {
                if (!string_token(r,path,len,&match,false)||!take(r,':')) return false;
            } else {
                char id[12];
                snprintf(id,sizeof id,"%u",index++);
                match=strlen(id)==len && !memcmp(path,id,len);
            }
            if (!value(r,match && len?(dot?dot+1:""):NULL,depth+1)) return false;
        } while (take(r,','));
        if (count) {
            snprintf(r->out,41,"%u",index<r->width?index:r->width);
            r->result=1;
        }
        return take(r,close);
    }
    if (c=='"') return string_token(r,NULL,0,NULL,wanted && r->kind=='t');
    if (!strncmp(r->p,"true",4)) { r->p+=4; if (wanted && !r->kind) r->result=1; return true; }
    if (!strncmp(r->p,"false",5)) { r->p+=5; if (wanted && !r->kind) r->result=0; return true; }
    if (!strncmp(r->p,"null",4)) { r->p+=4; return true; }
    return number(r,wanted);
}
int taf_json(const char *text,const char *path) {
    reader r={.p=text,.result=-1};
    return value(&r,path,0) && !peek(&r) ? r.result : -1;
}

// The plan is compiler-owned. Validate every requested field into a staging
// buffer on the worker and publish only when the entire projection succeeds.
int taf_project(const char *text,const char *plan,char fields[24][161]) {
    unsigned i=0;
    while (*plan) {
        char kind;
        unsigned width,row;
        int guard;
        const char *colon=strchr(plan,':');
        if (!colon || i>=24 || sscanf(plan,"%c,%u,%d,%u",&kind,&width,&guard,&row)!=4 ||
            guard>=(int)i || guard< -1 ||
            !(kind=='d'?width<=4:kind=='t'?width<=160:kind=='a'&&width<=9999)) return -1;
        plan=colon+1;
        size_t n=strcspn(plan,";");
        if (n>128) return -1;
        char path[129];
        memcpy(path,plan,n);
        path[n]=0;
        plan+=n;
        if (*plan) plan++;
        fields[i][0]=0;
        if (guard<0 || (unsigned)atoi(fields[guard])>row) {
            reader r={text,-1,kind,width,fields[i]};
            if (!value(&r,path,0) || peek(&r) || r.result!=1) return -1;
        }
        i++;
    }
    return i?1:-1;
}
