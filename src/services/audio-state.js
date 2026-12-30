// Scope follows the service given to this view, including nested apps.
export function audioState(audio) {
  const supported = audio?.supported === true && typeof audio.supports === 'function';
  const has = channel => supported && audio.supports(channel) === true;
  return Object.freeze({
    supported,effects:has('effects'),music:has('music'),ambience:has('ambience'),
    muted:supported && audio.muted === true,blocked:supported && audio.blocked === true,
  });
}
