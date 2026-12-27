import {createElement as h,runView} from '@lowtolerance/taf';
export default function app(ui) {
  return runView(ui,({exit})=>h('box',{w:36,h:6},
    h('button',{onActivate:()=>exit(1)},'Isolation OK')));
}
