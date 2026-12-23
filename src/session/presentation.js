// Private bridges for the in-process host. No transport or session escapes
// into AppView, and third-party ViewHosts need no additional methods.
export const presentation = new WeakMap();
export const activeMotion = new WeakMap();
