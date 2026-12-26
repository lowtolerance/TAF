import { createReader } from '../ui/semantics.js';

const spanish = {
  box:'panel', group:'grupo', dialog:'diálogo', form:'formulario', status:'estado', formError:'error',
  button:'botón', checkbox:'casilla', editor:'editor', input:'campo', menu:'menú', list:'lista',
  tabs:'pestañas', table:'tabla', progress:'progreso', text:'texto', surface:'superficie',
  checked:'marcada', unchecked:'sin marcar', protected:'protegido', disabled:'desactivado',
  required:'obligatorio', invalid:'no válido', activate:'activar', select:'elegir', edit:'editar', toggle:'cambiar',
};

export function sessionReader() {
  return createReader({translate:(token,tag) => /^es(-|$)/i.test(tag) ? spanish[token] : undefined});
}

// One pending tree per connection. Compare only presented output, so a
// blocked writer never drops a prompt in favour of an intermediate draw.
export function plainOutput() {
  let read = sessionReader();
  let pending, previous, repeat = false, interacted = false;
  return {
    capture(items) { pending = items; },
    input() { interacted = true; },
    repeat() { repeat = true; },
    flush() {
      if (repeat && !pending && previous) {
        repeat = false;
        return previous;
      }
      const {text,announcement} = read(pending ?? []);
      pending = undefined;
      const page = text || 'No text description for this view.';
      let output;
      if (repeat || !previous) output = page;
      else if (page !== previous && interacted) {
        // Ignore unchanged labels and a focus marker being removed. Keep
        // duplicate controls in their logical order, even after navigation.
        const before = previous.split('\n');
        output = page.split('\n').filter((line,i) =>
          before[i] !== line && before[i] !== '> '+line).join('\n');
      } else output = announcement;
      previous = page;
      repeat = interacted = false;
      return output;
    },
    clear() { read = sessionReader(); pending = previous = undefined; repeat = interacted = false; },
  };
}
