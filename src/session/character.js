// Call only after the transport-specific character check. Forward just the
// shortcut modifiers. Host-only fields and arbitrary references stay out.
export function character(ch, key) {
  const event = {name:'char',ch};
  if (key.ctrl === true) event.ctrl = true;
  if (key.alt === true) event.alt = true;
  return event;
}
