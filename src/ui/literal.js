export function literal(value) {
  return value.replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu, '?');
}
