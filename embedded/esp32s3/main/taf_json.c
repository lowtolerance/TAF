// Validate the complete document while projecting one field. No JSON tree or
// dynamic allocation. The selector grammar is restricted to ASCII by JSX.
#include <stdbool.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <math.h>

typedef struct { const char *p; int result; } reader;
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
static bool string_token(reader *r,const char *key,size_t len,bool *match) {
    if (!take(r,'"')) return false;
    size_t i=0;
    bool same=key!=NULL;
    while (*r->p!='"') {
        unsigned c=(unsigned char)*r->p++;
        if (c<32) return false;
        if (c=='\\') {
            c=(unsigned char)*r->p++;
            if (c=='u') {
                c=0;
                for (int j=0;j<4;j++) {
                    char h=*r->p++;
                    if (digit(h)) c=c*16+h-'0';
                    else if (h>='a'&&h<='f') c=c*16+h-'a'+10;
                    else if (h>='A'&&h<='F') c=c*16+h-'A'+10;
                    else return false;
                }
            } else if (!c || !strchr("\"\\/bfnrt",c)) return false;
            else c=256; // No short escape can occur in a selector.
        } else if (c>=128) {
            if (c<194 || c>244) return false;
            int n=c<224?1:c<240?2:3;
            unsigned first=(unsigned char)*r->p;
            if ((c==224&&first<160)||(c==237&&first>=160)||
                (c==240&&first<144)||(c==244&&first>=144)) return false;
            while (n--) if (((unsigned char)*r->p++ & 192)!=128) return false;
        }
        if (same && (i>=len || c!=(unsigned char)key[i])) same=false;
        i++;
    }
    r->p++;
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
        if (n>=0 && n<=9999 && n==(int)n) r->result=(int)n;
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
        if (take(r,close)) return true;
        const char *dot=path?strchr(path,'.'):NULL;
        size_t len=dot?(size_t)(dot-path):path?strlen(path):0;
        unsigned index=0;
        do {
            bool match=false;
            if (c=='{') {
                if (!string_token(r,path,len,&match)||!take(r,':')) return false;
            } else if (len) {
                char id[12];
                snprintf(id,sizeof id,"%u",index++);
                match=strlen(id)==len && !memcmp(path,id,len);
            }
            if (!value(r,match && len?(dot?dot+1:""):NULL,depth+1)) return false;
        } while (take(r,','));
        return take(r,close);
    }
    if (c=='"') return string_token(r,NULL,0,NULL);
    if (!strncmp(r->p,"true",4)) { r->p+=4; if (wanted) r->result=1; return true; }
    if (!strncmp(r->p,"false",5)) { r->p+=5; if (wanted) r->result=0; return true; }
    if (!strncmp(r->p,"null",4)) { r->p+=4; return true; }
    return number(r,wanted);
}
int taf_json(const char *text,const char *path) {
    reader r={text,-1};
    return value(&r,path,0) && !peek(&r) ? r.result : -1;
}
