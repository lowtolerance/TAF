// The smallest useful view: one counter and one moving part. It uses only 1.x API, so every candidate can run it.
export default {
  measures:'A key press, until the new count is on screen, with a clock redrawing ten times a second',
  async open({load}) {
    const {createElement:h,runView} = await load('@lowtolerance/taf');
    return {
      async app(ui) {
        let count = 0, phase = 0, redraw;
        const timer = setInterval(() => { phase++; redraw?.(); },100);
        try {
          await runView(ui,({cols,rows,invalidate}) => {
            redraw = invalidate;
            return h('column',null,h('text',{h:1},`Keys ${count}.`),
              ...Array.from({length:Math.max(0,rows-2)},(_,i) => h('text',{h:1},((phase+i)%2 ? '. ' : ' .').repeat(cols >> 1))));
          },{onKey({key},{exit}) { if (key.name === 'escape') exit(); else count++; }});
        } finally { clearInterval(timer); }
      },
      ready:text => text().startsWith('Keys 0.'),
      *steps() { for (let n = 1;; n++) yield {send:'a',see:text => text().startsWith(`Keys ${n}.`)}; },
      leave:['\x1b'],
    };
  },
};
