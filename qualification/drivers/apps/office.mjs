// Write, with no file or clipboard access: the same as Office offers a remote caller.
export default {
  measures:'A letter typed into a new document, or deleted, until the page shows it',
  async open({load}) {
    const {default:app} = await load('examples/office/app.js');
    return {
      app,ready:text => text().includes('New document'),
      enter:[{send:'\r',see:text => text().includes('Untitled.md') && text().includes('Start typing')}],
      *steps({random}) {
        for (;;) {
          const word = 'qz'+String.fromCharCode(97+Math.floor(random()*26));
          for (let i = 1; i <= word.length; i++) yield {send:word[i-1],see:text => new RegExp(`^ +${word.slice(0,i)} *$`,'m').test(text())};
          for (let i = word.length-1; i >= 0; i--) yield {send:'\x7f',see:text => i ? new RegExp(`^ +${word.slice(0,i)} *$`,'m').test(text()) : text().includes('Start typing')};
        }
      },
      // Office may ask about the document. Right moves from Save to Don't save.
      leave:['\x11','\x1b[C','\r'],
    };
  },
};
