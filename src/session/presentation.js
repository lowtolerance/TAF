// Private bridges for the in-process host. No transport or session escapes
// into AppView, and third-party ViewHosts need no additional methods.
export const presentation = new WeakMap();
export const activeMotion = new WeakMap();

// Optional pre-session negotiation hands input to the one existing decoder.
export const inputHandoffs = new WeakMap();

// Unlike presentation, this map is keyed only by actual host sessions.
export const diagnosticSources = new WeakMap();

// Only the web transport can grant this side channel at hello. Packet identity
// distinguishes text messages from arbitrary terminal bytes on the same writer.
export const effectClients=new WeakSet();
export const effectMessages=new WeakSet();
