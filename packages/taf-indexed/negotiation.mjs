// Only parse a complete XTVERSION DCS reply. Match the host's printable-body limit.
export const probe = '\x1b[>q';

export function advertised(reply) {
  if (typeof reply !== 'string' || !/^\x1bP>\|[ -~]{1,96}\x1b\\$/.test(reply)) return false;
  return reply.slice(4,-2).trim().split(' ').includes('IDX1',1);
}
