// Check installed consumers outside the checkout, with zero or one solver.
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'taf-physics-'));
const cli = process.env.npm_execpath || (process.platform === 'win32' &&
  join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'));
function npm(cwd, ...args) {
  args.push('--offline', '--ignore-scripts', '--no-update-notifier', '--no-audit',
    '--no-fund', '--cache', join(dir, 'cache'));
  return execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args,
    {cwd, encoding:'utf8', timeout:60000});
}
const node = (...args) => execFileSync(process.execPath, args,
  {cwd:dir, stdio:'inherit', timeout:30000});

try {
  const [pkg] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', dir));
  writeFileSync(join(dir, 'package.json'), '{"private":true,"type":"module"}');
  npm(dir, 'install', '--no-save', join(dir, pkg.filename));
  node('--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {apiIndex} from '@lowtolerance/taf/dev';
    assert.ok(!apiIndex().discovery.examples.includes('Physics Lab'));
    import {createSurface} from '@lowtolerance/taf';
    import {createPhysicsWorld} from '@lowtolerance/taf/physics';
    assert.equal(typeof createSurface, 'function');
    assert.equal(typeof createPhysicsWorld, 'function');
    for (const n of [2, 3])
      assert.throws(() => import.meta.resolve('@dimforge/rapier'+n+'d-compat'), {code:'ERR_MODULE_NOT_FOUND'});
  `);

  // Even the declarations must work before a solver is installed.
  for (const n of [2, 3]) {
    const vector = n === 2 ? '[1, 0]' : '[1, 0, 0]';
    writeFileSync(join(dir, n+'.ts'), `
      import {createPhysicsWorld,createVoxelTerrain,createPhysicsStream,createPhysicsReplica} from '@lowtolerance/taf/physics';
      import {createWorld} from '@lowtolerance/taf/voxel/world';
      const world = await createPhysicsWorld({dimensions:${n}});
      try {
        const ball = world.ball({position:${vector}, radius:0.5, mass:1});
        ball.applyImpulse(${vector});
        world.step();
        if (!(ball.position[0] > 1)) throw Error('Ball did not move');
        const zero = ${n===2?'[0, 0]':'[0, 0, 0]'} as const;
        const point = ${n===2?'[4, 3]':'[4, 3, 0]'} as const;
        const terrain = createVoxelTerrain(world,{source:createWorld(),min:point,
          size:${n===2?'[2, 1]':'[2, 1, 1]'}});
        const hero=world.character({position:zero});
        hero.move(${vector});
        const projectile=world.projectile({position:point,velocity:zero});
        if (!projectile.ccd) throw Error('Projectile CCD is off');
        world.explode({position:point,radius:2,impulse:1});
        if (terrain.destroy(point,3).length!==2) throw Error('Voxel removal failed');
        terrain.free();
        const car=world.vehicle({position:point});
        car.drive({throttle:1});
        const stream=createPhysicsStream<${n},{driver:number}>();
        const viewer=createPhysicsReplica<${n},{driver:number}>();
        stream.push(world.snapshot(),{driver:car.body.id});
        if(!viewer.receive(stream.packet())) throw Error('Missing initial keyframe');
        world.step();
        stream.push(world.snapshot(),{driver:car.body.id});
        if(!viewer.receive(stream.packet(viewer.sequence)) || viewer.current?.meta?.driver!==car.body.id
          || viewer.current.snapshot.tick!==world.tick || !car.wheels.length) throw Error('Vehicle sync failed');
      } finally { world.free(); }
    `);
  }
  node(join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmitOnError',
    '--target', 'ES2022', '--module', 'NodeNext', '--lib', 'ES2022',
    '--typeRoots', join(dir, 'empty-types'), '2.ts', '3.ts');
  for (const n of [2, 3]) {
    const peer = 'node_modules/@dimforge/rapier'+n+'d-compat';
    cpSync(join(root, peer), join(dir, peer), {recursive:true});
    node(n+'.js');
    rmSync(join(dir, peer), {recursive:true});
  }
  console.log('Packed physics passed with no solver, 2D alone and 3D alone.');
} finally {
  rmSync(dir, {recursive:true, force:true});
}
