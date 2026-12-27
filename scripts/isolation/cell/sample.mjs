import {createElement as h,runView} from '@lowtolerance/taf';
import {writeSync} from 'node:fs';
import {getHeapStatistics} from 'node:v8';

// Exercise memory outside V8 without driving the host into an OOM state.
const mib=1024*1024;
const pressure=Buffer.alloc(64*mib,0x55);
if (getHeapStatistics().heap_size_limit>320*mib) process.exit(44);
// Neither application stream may reach a terminal or the supervisor log.
const line='TAF_OUTPUT_PROBE'.repeat(256);
for (const fd of [1,2]) {
  try {
    for (let i=0;i<256;i++) writeSync(fd,line);
  } catch {
    // A closed descriptor also prevents delivery.
  }
}

export default function app(ui) {
  if (pressure[pressure.length-1]!==0x55) process.exit(45);
  return runView(ui,({exit})=>h('box',{w:36,h:6},
    h('button',{onActivate:()=>exit(1)},'Isolation OK')));
}
