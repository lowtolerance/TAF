import {createElement as h,useRef,useState} from '@lowtolerance/taf/ui';

// One printable cell per displayed character, even on CP437 terminals.
// Preserve blank lines and hard-wrap only when a word cannot fit.
export function wrapLines(value,cols) {
  const width=Math.max(1,cols);
  const lines=[];
  for (const line of value.split(/\r?\n/)) {
    const text=line.replace(/[^ -~]/gu,'?');
    let start=0;
    while (text.length-start>width) {
      const space=start+text.slice(start,start+width+1).lastIndexOf(' ');
      const end=space>start ? space : start+width;
      lines.push(text.slice(start,end));
      start=end+(space>start ? 1 : 0);
    }
    lines.push(text.slice(start));
  }
  return lines;
}

// Count from the newest page so streaming output follows the tail until
// the caller pages back. The input keeps focus and its draft throughout.
export function usePager() {
  const [offset,scroll]=useState(0);
  const pages=useRef({back:0,last:0});
  return {
    offset,pages,
    reset:()=>scroll(0),
    key(event) {
      const {name}=event.key;
      const {back,last}=pages.current;
      if (!last || (name!=='pageup' && name!=='pagedown')) return false;
      scroll(Math.max(0,Math.min(last,back+(name==='pageup'?1:-1))));
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
  };
}

export function Transcript({messages,speaker='AI',pager}) {
  return h('container',{grow:1},({cols,rows})=>{
    const lines=[];
    for (const {role,content,local} of messages) {
      const user=role==='user';
      const prefix=user ? 'You' : local ? 'Local' : speaker.replace(/[^ -~]/gu,'?');
      for (const text of wrapLines(prefix+'> '+content,cols)) lines.push({user,text});
    }
    const label=pager && lines.length>rows && rows>1;
    const size=Math.max(1,label ? rows-1 : rows);
    const last=Math.max(0,Math.ceil(lines.length/size)-1);
    const back=Math.min(pager?.offset ?? 0,last);
    if (pager) pager.pages.current={back,last};
    const end=lines.length-back*size;
    const visible=lines.slice(Math.max(0,end-size),end);
    return h('column',{},
      label ? h('text',{h:1,fg:14},'PgUp/PgDn   '+(last-back+1)+'/'+(last+1)) : null,
      ...visible.map(line=>h('text',{h:1,fg:line.user ? 11 : 7},line.text)));
  });
}

export function incomplete(error) {
  return ['AI_TRUNCATED','AI_INCOMPLETE','AI_STOPPED'].includes(error?.code);
}
