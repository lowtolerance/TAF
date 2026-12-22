// A synchronous SQLite call may spend all its time inside native code.
// A separate process lets the TAF host cancel even an unbounded query.
import { openDatabase } from './database.js';

let db;
process.on('message',({method,options,source}) => {
  try {
    db ??= openDatabase(source,{isolated:true});
    const start = performance.now();
    const result = db[method](options);
    process.send({result,ms:Math.round((performance.now()-start)*10)/10});
  } catch (error) {
    const message = /authorization denied|not authorized|readonly|prohibited/i.test(error.message)
      ? 'Read-only connection. Use SELECT, WITH or EXPLAIN.' : error.message;
    process.send({error:message});
  }
});
process.on('disconnect',() => { db?.close(); process.exit(); });
