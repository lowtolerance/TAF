// A host can end one invocation, including its pending input and children,
// without ending the parent application or its terminal session.
export const applicationScopes = new WeakMap();
