// Data contracts only. Discovery uses framework metadata and never loads a project.
import {PROFILES} from '../term/caps.js';
import {version} from '../services/versions.js';
import {openItem,pasteClipboard,viewDocument} from '../intents/contracts.js';

const object = (properties,required=Object.keys(properties))=>
  ({type:'object',properties,required,additionalProperties:false});
const schema = (name,title,shape,examples)=>({
  $schema:'https://json-schema.org/draft/2020-12/schema',
  $id:'urn:taf:schema:'+name+':1','x-taf-version':1,title,...shape,examples,
});
// Some expression engines also match $ before a trailing newline.
const text = pattern=>({type:'string',pattern,not:{pattern:'\\n'}});
const simple = ()=>text(/^[a-z][a-z0-9-]{0,47}$/.source);
const app = ()=>({...text(/^[a-z][a-z0-9-]{0,47}(\.[a-z][a-z0-9-]{0,47})+$/.source),maxLength:128});
const label = ()=>({...text(/^[ -~]*[!-~][ -~]*$/.source),minLength:1,maxLength:32});
const positive = ()=>({type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER});
const list = items=>({type:'array',items,uniqueItems:true,maxItems:16});
const names = (items=simple())=>({...list(items),default:[]});
const exact = version.source.replaceAll('\\d','[0-9]');

function manifest(example) {
  return {
    ...schema('manifest','TAF application manifest',object({
      schema:{const:1},
      id:app(),label:label(),entry:{...simple(),description:'Symbolic host entry point.'},
      version:text(exact),
      taf:{type:'string',description:'Exact host version or a compatible minimum within major version 1.',
        anyOf:[text(exact),{allOf:[text('^\\^'+exact.slice(1)),{pattern:'^\\^1\\.'}]}]},
      requires:names(),optional:names(),actions:names(),panels:names(),
      events:names({...text(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+\.v[1-9][0-9]*$/.source),maxLength:96}),
      locales:names(text(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$/.source)),
      storageSchema:positive(),
      lifecycle:{
        ...object({policy:{enum:['drain','resume']},checkpointSchema:positive()},['policy']),
        if:{properties:{policy:{const:'resume'}}},then:{required:['checkpointSchema']},
      },
      accessibility:object({plain:{type:'boolean'}}),
      dependencies:{type:'object',propertyNames:app(),additionalProperties:text(exact),maxProperties:16,default:{}},
    },['schema','id','label','entry','version','taf']),[example]),
    // These conditions depend on source bytes, sibling values or the chosen host.
    'x-taf-runtime':{
      validator:'@lowtolerance/taf/manifest#parseManifest',maxUtf8Bytes:8192,uniqueJsonKeys:true,
      disjoint:['requires','optional'],excludeSelfDependency:true,checkTarget:true,defaultTarget:'1.3.0',
    },
  };
}

function capabilities() {
  return {
    ...schema('capabilities','TAF terminal profile',object({
      name:{type:'string'},term:{type:'string'},encoding:{enum:['utf8','cp437']},
      color:{enum:[16,256,'truecolor']},boldBright:{type:'boolean'},avoidLastCell:{type:'boolean'},
      mouse:{enum:['none','sgr','legacy'],description:'Mouse reporting needs a separate host grant.'},
      cellArt:{enum:['native','balanced','solid'],description:'UTF-8 cell art encoding. Classic CP437 always uses native glyphs.'},
    },['name','encoding','color','boldBright','avoidLastCell']),structuredClone(Object.values(PROFILES))),
    description:'Serializable Profile fields. makeCaps adds the live encoder and decoder.',
    'x-taf-negotiation':{module:'@lowtolerance/taf/term/client',host:'detectClient',view:'capabilitiesFor',default:'passive'},
    'x-taf-profiles':Object.keys(PROFILES),'x-taf-default':'ansi',
    // Separate host assertions. These do not extend the serializable Profile.
    'x-taf-bitmap':{
      module:'@lowtolerance/taf/term/bitmap',capabilities:'BitmapCapabilities',
      default:'text',requests:['text','auto','kitty','sixel'],exclusive:true,
      requires:{kitty:['kittyGraphics'],sixel:['sixel','cellWidth','cellHeight']},
      optional:{sixel:{sixelColors:{minimum:2,maximum:256,default:256}}},
      fallback:['plain','cells','cp437','16-color'],
    },
  };
}

function intents(example,standards) {
  const media = {...text(/^[a-z][a-z0-9-]*\/[a-z0-9][a-z0-9.+_-]*$/.source),maxLength:96};
  const examples = Object.values(standards).map(({app,action,version,requiresDocument,accepts})=>
    ({app,action,version,requiresDocument,accepts:[...accepts],label:example.label}));
  // A discovery descriptor carries no validators, payload or live ticket.
  const standard = ({action,version,requiresDocument},input)=>({
    action,version,requiresDocument,input,output:{enum:['opened','cancelled']},
  });
  return {
    ...schema('intents','TAF discovered intent',object({
      app:app(),action:simple(),version:{type:'integer',minimum:1,maximum:65535},label:label(),
      requiresDocument:{type:'boolean'},accepts:list(media),
    }),examples),
    if:{properties:{requiresDocument:{const:true}}},then:{properties:{accepts:{minItems:1}}},
    'x-taf-standard':{
      openItem:standard(standards.openItem,text(/^[a-z0-9][a-z0-9_-]{0,63}$/.source)),
      viewDocument:standard(standards.viewDocument,{type:'null'}),
      pasteClipboard:standard(standards.pasteClipboard,{type:'null'}),
    },
    'x-taf-grants':{
      source:['intents'],target:['intents'],targetManifestField:'actions',signedBindings:true,
      operations:['discover','send','receive','reply','share','read'],
      document:'Pass a live ticket separately. Discovery never grants access.',
    },
  };
}

export function schemas() {
  const id = 'example.reader';
  const standards = {openItem:openItem(id),viewDocument:viewDocument(id,['text/plain']),
    pasteClipboard:pasteClipboard(id,['text/plain'])};
  const example = {schema:1,id,label:'Reader',entry:'reader',version:'1.0.0',taf:'^1.3.0',
    requires:['intents'],actions:Object.values(standards).map(c=>c.action)};
  return {manifest:manifest(example),capabilities:capabilities(),intents:intents(example,standards)};
}
