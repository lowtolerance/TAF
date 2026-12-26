// Keep the host namespace alphabetic at the start. Message parts may be IDs.
export const namespaced = /^[a-z][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)+$/i;
