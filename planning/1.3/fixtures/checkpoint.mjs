// JS host views can omit the flag regardless of what their declarations say.
import assert from 'node:assert/strict';
import { createAppRegistry } from '@lowtolerance/taf/runtime';

for (const flag of [undefined, false, 1, true]) {
  const registry = createAppRegistry();
  try {
    const view = {signal:new AbortController().signal};
    if (flag !== undefined) view.canCheckpoint = flag;
    let calls = 0;
    const generation = schema => ({
      schema, start:() => 0, save:n => n, restore:n => n, validate:Number.isInteger,
      async step() {
        if (++calls === 1) return {checkpoint:true};
        return {done:true, value:schema};
      },
    });
    const app = registry.register('example', generation(1), {policy:'resume'});
    const result = app.app(view);
    app.stage(generation(2));
    assert.ok(app.commit());
    assert.equal(await result, flag === true ? 2 : 1);
    assert.equal(app.active, 0);
  } finally { registry.close(); }
}
