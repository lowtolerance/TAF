import {readFileSync} from 'node:fs';
import {exercise} from './session.mjs';
const sample=readFileSync(new URL('./cell/sample.mjs',import.meta.url));
const args=process.argv.slice(2);

if (args.length===1 && args[0]==='--stdin') {
  const chunks=[];
  let size=0;
  for await (const chunk of process.stdin) {
    size+=chunk.length;
    if (size>128*1024) throw Error('Module exceeds 128 KiB');
    chunks.push(chunk);
  }
  await exercise(Buffer.concat(chunks),'module');
  console.log('Isolated module exited with status zero. This result grants no trust.');
} else if (args.length===1 && args[0]==='--hosted') {
  await exercise(sample,'hosted');
} else if (args.length) {
  throw Error('Expected no arguments, --hosted or --stdin');
} else {
  await exercise(sample,'capture');
  await exercise(Buffer.from('process.exit(73)'),'crash');
  await exercise(Buffer.from('for (;;) {}'),'timeout');
  await exercise(sample,'recovery');
}
