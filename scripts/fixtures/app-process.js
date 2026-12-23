import { serveWorker } from '@lowtolerance/taf/runtime/process';
import { setTimeout as delay } from 'node:timers/promises';

serveWorker(async ({prefix})=>{
  if (prefix === 'refuse') throw Error('invalid config');
  if (prefix === 'stall') await delay(10000);
  return async input=>{
    if (input === 'exit') process.exit(7);
    if (input === 'slow') await delay(70);
    if (input === 'hang') await delay(10000);
    if (input === 'malformed') return 'wrong';
    if (input === 'seq') process.send({protocol:1,seq:-10,data:'wrong'});
    if (prefix === 'invalid') return false;
    if (process.env.TAF_TEST_PRIVATE || process.execArgv.length) throw Error('Leaked host context');
    return prefix+input;
  };
});
