export function isTransition(kind) {
  return kind === 'wipe' || kind === 'slide' || kind === 'cut' ||
    kind === 'wipeDown' || kind === 'slideDown';
}
