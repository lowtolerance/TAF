// Freedoom, level 1, turning on the spot. The game draws all the time, so frames are real frames.
export default {
  animated:true,
  measures:'A turn key, until the first frame after the player has turned',
  async open({load,changed}) {
    const {createDoom,play,memoryStorage} = await load('src/index.js'), {loadEngine,loadGame} = await load('src/game.js');
    const doom = createDoom({module:loadEngine(),...loadGame(),args:['-warp','1','1','-nomonsters'],storage:memoryStorage()});
    let seen, first;
    const services = {stats(s) { seen = {...s,state:{...s.state}}; changed(); }};
    return {
      // Doom brings its own host code, which makes the session. Measure that, not a copy of it.
      run:terminal => play(terminal,doom,services),
      ready:() => !!seen?.state.playing && seen.painted > 5,
      settled() { first = {...seen}; },
      *steps() {
        for (let n = 0;; n++) {
          const from = seen.state.angle, painted = seen.painted;
          yield {send:n%8 < 4 ? '\x1b[C' : '\x1b[D',see:() => seen.state.angle !== from && seen.painted > painted};
        }
      },
      frames:() => seen.painted, // writes also carry questions to the terminal
      stats:() => ({painted:seen.painted-first.painted,skipped:seen.skipped-first.skipped,quality:seen.quality}),
      leave:['\x18'],
    };
  },
};
