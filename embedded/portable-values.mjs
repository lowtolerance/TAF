// Inlined into desktop apps using decimal expressions. Use exact intermediate
// products, then narrow back to the same signed integer slots as firmware.
export function pvOp(a,op,b) {
  const x=BigInt(a),y=BigInt(b);
  let n=op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:x*10000n;
  let d=op==='*'?10000n:op==='/'?y:1n;
  if (!d) return 0;
  const negative=(n<0n)!==(d<0n);
  if (n<0n) n=-n;
  if (d<0n) d=-d;
  const units=Number((n+d/2n)/d);
  return units?(negative?-1:1)*Math.min(99999999,units):0;
}
export function pvFixed(value,digits) {
  const divisor=10**(4-digits);
  const units=Math.floor((Math.abs(value)+Math.floor(divisor/2))/divisor);
  const text=String(units).padStart(digits+1,'0');
  return (value<0&&units?'-':'')+(digits?text.slice(0,-digits)+'.'+text.slice(-digits):text);
}
