// Betrayed Alliance, a free game. Its opening runs at 20 times speed, then time is normal while measuring.
// The measured screen is still between letters, so it has no frame rate to report.
export default {
  measures:'A letter typed at the game\'s own name prompt, or deleted, until the picture shows it',
  async open({load,profile}) {
    const {createPlayer,memoryStorage,readGame} = await load('src/index.js');
    let speed = 20, base = 0, from = performance.now();
    const now = () => base+(performance.now()-from)*speed;
// Classic terminals fill the box with block characters, so keep only the letters of the line below the prompt.
    const field = text => {
      const lines = text().split('\n'), at = lines.findIndex(l => l.includes('your name:'));
      return at < 0 ? undefined : lines.slice(at+1,at+7).join('').replace(/[^a-z]/g,'');
    };
    const files = readGame('games/betrayed-alliance');
    return {
      app:createPlayer({files,storage:memoryStorage(),clock:{now,date:() => new Date(1.7e12)}}),
      services:profile.caps === 'ansi' ? {colors:16} : {},
      ready:text => text().trim().length > 40,
      enter:[
        {send:'\r',waitMs:300},
        {send:'\x1b',see:text => text().includes('score:')},
        {send:'\r',everyMs:400,steadyMs:300,see:text => text().includes('knowing your name')},
      ],
      settled() { base = now(); from = performance.now(); speed = 1; },
      *steps({random}) {
        for (;;) {
          const word = Array.from({length:3},() => String.fromCharCode(97+Math.floor(random()*26))).join('');
          for (let i = 1; i <= 3; i++) yield {send:word[i-1],see:text => field(text) === word.slice(0,i)};
          for (let i = 2; i >= 0; i--) yield {send:'\x7f',see:text => field(text) === word.slice(0,i)};
        }
      },
      leave:['\x18'],
    };
  },
};
