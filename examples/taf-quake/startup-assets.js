import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

// Only content-addressed public JavaScript may be reused across visits.
export function startupAssets(files,html){
  const assets=new Map();
  for(const file of files){
    const name='/'+file.path.replaceAll('\\','/').split('/').pop();
    const raw=file.contents;
    const item={raw,gzip:gzipSync(raw)};
    assets.set(name,item);
    if(name==='/client.js'){
      const version=createHash('sha256').update(raw).digest('hex').slice(0,24);
      const route='/client-'+version+'.js';
      assets.set(route,{...item,immutable:true});
      html=html.toString().replace('./client.js','.'+route);
    }
  }
  assets.set('/',{raw:html});
  return assets;
}

export function representation(asset,encoding=''){
  const gzip=asset.gzip && encoding.split(',').some(token=>
    /^gzip(?:\s*;\s*q=(?:1(?:\.0{1,3})?|0?\.\d{1,3}))?$/i.test(token.trim()) &&
    !/q=0?\.0+$/i.test(token.trim()));
  return {
    body:gzip ? asset.gzip : asset.raw,
    headers:{
      'Cache-Control':asset.immutable?'public, max-age=31536000, immutable':'no-store',
      Vary:'Accept-Encoding',
      ...(gzip?{'Content-Encoding':'gzip'}:{}),
    }
  };
}
