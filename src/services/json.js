// JSON.parse keeps only the last occurrence of a name. Compare decoded
// names so that a Unicode escape cannot conceal a duplicate key.
// Scan only syntactically valid, size-bounded JSON and skip quoted values.
export function parseUniqueJSON(json,duplicate) {
  const result = JSON.parse(json);
  const objects = [];
  for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token==='{') objects.push(new Set());
    else if (token==='}') objects.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      const fields = objects.at(-1);
      if (fields.has(key)) throw TypeError(duplicate);
      fields.add(key);
    }
  }
  return result;
}
