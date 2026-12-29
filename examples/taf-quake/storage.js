// Only administrator-supplied, trusted data. The native engine predates
// untrusted mods. Never mount an upload directory here.
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,constants} from 'node:fs';
import {copyFile,lstat,mkdir,mkdtemp,open,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';

const digest=value=>createHash('sha256').update(value).digest('hex');
const saveLimit=8*1024*1024;
async function boundedFile(path,limit) {
  const stat=await lstat(path);
  if(!stat.isFile() || stat.size>limit) throw Error('Invalid file');
  return readFile(path);
}

export async function catalog(root,game='id1') {
  if(!/^[a-z][a-z0-9_]{0,15}$/.test(game)) throw Error('Invalid game');
  const files=[], levels=new Set(), hash=createHash('sha256');
  for(const dir of new Set(['id1',game])) {
    for(let i=0;i<10;i++) {
      const name='pak'+i+'.pak', path=resolve(root,dir,name);
      const stat=await lstat(path).catch(error=>{
        if(i>0 && error.code==='ENOENT') return;
        throw error;
      });
      if(!stat) break;
      if(!stat.isFile() || stat.size<12 || stat.size>0x7fffffff) throw Error('Invalid PAK');
      const file=await open(path,'r');
      try {
        const header=Buffer.alloc(12);
        await file.read(header,0,12,0);
        const off=header.readUInt32LE(4),len=header.readUInt32LE(8);
        if(header.toString('latin1',0,4)!=='PACK'||off<12||!len||len%64||
           len>2048*64||off+len>stat.size) throw Error('Invalid PAK directory');
        const entries=Buffer.alloc(len);
        if((await file.read(entries,0,len,off)).bytesRead!==len)throw Error('Invalid PAK directory');
        for(let pos=0;pos<len;pos+=64){
          const path=entries.toString('latin1',pos,pos+56).split('\0')[0];
          const match=/^maps[/]([a-zA-Z0-9_]{1,24})[.]bsp$/.exec(path);
          if(match)levels.add(match[1]);
        }
      } finally {await file.close();}
      hash.update(dir+'/'+name+'/'+stat.size+'/');
      for await(const chunk of createReadStream(path)) hash.update(chunk);
      files.push({dir,name,path});
    }
  }
  return {game,files,levels,version:hash.digest('hex')};
}

export async function workspace(data,saves,user) {
  const cwd=await mkdtemp(join(tmpdir(),'tafq-'));
  const remove=()=>rm(cwd,{recursive:true,force:true,maxRetries:4});
  try {
    for(const {dir,name,path} of data.files) {
      await mkdir(join(cwd,dir),{recursive:true});
      await copyFile(path,join(cwd,dir,name),constants.COPYFILE_FICLONE);
    }
    const active=join(cwd,data.game,'taf.sav');
    const home=resolve(saves,data.version,digest(user));
    const current=join(home,'current'),previous=join(home,'previous');
    const read=async path=>{
      let bytes;
      try {bytes=await boundedFile(path,saveLimit+64);}
      catch(error) {
        if(error.code==='ENOENT'||error.message==='Invalid file') return;
        throw error;
      }
      if(bytes.length>64 && digest(bytes.subarray(64))===bytes.toString('ascii',0,64)) return bytes;
    };
    async function replace(path,bytes) {
      const temp=join(home,randomUUID());
      try {
        await writeFile(temp,bytes,{mode:0o600,flag:'wx',flush:true});
        await rename(temp,path);
      } finally {await rm(temp,{force:true});}
    }
    return {cwd,remove,
      async save() {
        const raw=await boundedFile(active,saveLimit);
        if(!/^5\r?\n/.test(raw.toString('latin1',0,4)) || !raw.toString('latin1',Math.max(0,raw.length-16)).trimEnd().endsWith('}'))
          throw Error('Incomplete engine save');
        await mkdir(home,{recursive:true,mode:0o700});
        const old=await read(current);
        if(old) await replace(previous,old);
        await replace(current,Buffer.concat([Buffer.from(digest(raw)),raw]));
      },
      async restore() {
        const bytes=await read(current)??await read(previous);
        if(!bytes) return false;
        await writeFile(active,bytes.subarray(64));
        return true;
      }
    };
  } catch(error) {await remove();throw error;}
}
