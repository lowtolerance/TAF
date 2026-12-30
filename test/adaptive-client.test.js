import test from 'node:test';
import assert from 'node:assert/strict';
import {geometry,adapt} from '../src/ui/responsive.js';

test('client conditions compose with local bounds without sharing caller state',()=>{
  const definitions = {small:{maxCols:79}, tools:{minRows:14,client:{pointer:true,plain:false}},
    quiet:{client:{reducedMotion:true}}, slow:{client:{constrained:true}}};
  const rules = {small:{w:12},tools:{h:3},quiet:{hidden:true},slow:{gap:0}};
  for (let i=0;i<200;i++) {
    const cols = [40,80,132][i%3], rows = i%2 ? 13 : 25;
    const client = {pointer:!!(i&2),plain:!!(i&4),reducedMotion:!!(i&8),constrained:!!(i&16)};
    const size = geometry(cols,rows,definitions,client);
    const result = adapt({responsive:rules},{definitions,size});
    assert.equal(result.w,cols<80 ? 12 : undefined);
    assert.equal(result.h,rows>=14 && client.pointer && !client.plain ? 3 : undefined);
    assert.equal(result.hidden,client.reducedMotion || undefined);
    assert.equal(result.gap,client.constrained ? 0 : undefined);
  }
  assert.deepEqual(geometry(80,25,definitions).active,[]);
  assert.throws(()=>geometry(40,10,{bad:{minCols:80,client:{mouse:true}}}),TypeError);
  assert.throws(()=>geometry(40,10,{bad:{client:{pointer:1}}}),TypeError);
});
