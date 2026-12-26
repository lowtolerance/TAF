export default {
  measures:'Down or Up in the sample table, until the new row number is on screen',
  async open({load}) {
    const {default:app} = await load('@lowtolerance/taf/sqlite');
    return {
      app,ready:text => text().includes('Row 1 / 72'),
      *steps() {
        for (let row = 1, by = 1;;) {
          if (row === 14) by = -1; else if (row === 1) by = 1;
          row += by;
          const want = `Row ${row} / 72`;
          yield {send:by > 0 ? '\x1b[B' : '\x1b[A',see:text => text().includes(want)};
        }
      },
      leave:['\x1b'],
    };
  },
};
