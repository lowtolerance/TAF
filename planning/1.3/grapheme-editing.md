# Editing whole graphemes

Supply a `textProfile` to each input or editor after the host has established the terminal encoding. Omitting it preserves the existing code-point behavior.

```js
import {createElement as h, createView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

const textProfile = {encoding:'utf8', width:'grapheme'};
const screen = new Screen(40,4);
const view = createView({pointer:true, motion:{mode:'off'}});
const tree = h('editor', {
  id:'reply', accessibleLabel:'Reply', textProfile,
  defaultValue:'Cafe\u0301 👩‍💻', maxLength:2000,
});
view.draw(screen,tree);
await view.dispatch({name:'backspace'});
view.draw(screen,tree);
```

Backspace removes the whole joined emoji in one operation. Left, Right, Delete, paste, pointer placement and editor undo use the same boundaries. Up and Down preserve a cell column. Clicking the continuation of a wide cluster puts the caret before it. Redraw after each change and stamp pointer reports with the current view revision.

- Use `{encoding:'cp437',width:'grapheme'}` for classic terminals. Decomposed accents can map to a single CP437 letter. Unsupported clusters use a single fallback. The underlying value and change events retain the source text.
- `maxLength` remains a code-point quota. Initial values and pastes stop at the last whole cluster that fits. Set a reasonable limit since edits rebuild the field's boundaries. Unchanged redraws reuse them.
- Masked inputs show one asterisk per cluster. The plain view omits their content. Treat application change and submit handlers as sensitive.
- Switching encoding or moving between code-point and grapheme mode resets the caret to the end and clears editor history. The host still owns terminal negotiation and input dispatch. Verify the width of emoji on the target client. Bidirectional layout and live session integration remain outside this preview.

Run `node --test test/ui/grapheme-edit.test.js` from the checkout.
