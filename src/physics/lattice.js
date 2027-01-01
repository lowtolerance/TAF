// Each vertex connects only to its immediate Moore neighbourhood. The number
// of links grows linearly with the node count even for a solid block.
const presets = {
  mesh:    {stiffness:600, damping:5},
  rope:    {rank:1, stiffness:2400, damping:5},
  cloth:   {rank:2, stiffness:700, damping:6, bend:.04},
  flag:    {rank:2, stiffness:950, damping:4, bend:.025},
  curtain: {rank:2, stiffness:600, damping:8, bend:.015},
  net:     {rank:2, stiffness:480, damping:3},
  jelly:   {solid:true, stiffness:55, damping:2, bulk:3500},
  rubber:  {solid:true, stiffness:450, damping:1, bulk:16000, material:'rubber'},
  flesh:   {solid:true, stiffness:120, damping:9, bulk:8000},
  metal:   {solid:true, stiffness:1800, damping:8, yieldStrain:.035, creep:24, material:'steel'}
};

function scalar(n,name,zero=false) {
  if (!Number.isFinite(n) || !Number.isFinite(Math.fround(n)) || (zero ? n<0 : Math.fround(n)<=0))
    throw RangeError('Invalid deformable '+name);
  return n;
}

export function coordinates(value,d,name) {
  if (!Array.isArray(value) || value.length!==d) throw TypeError('Invalid deformable '+name);
  return Array.from(value,n=>{
    if (!Number.isFinite(n) || !Number.isFinite(Math.fround(n))) throw RangeError('Invalid deformable '+name);
    return n;
  });
}

export function lattice(d,options) {
  const {kind='mesh'}=options;
  if (typeof kind!=='string' || !Object.hasOwn(presets,kind)) throw TypeError('Invalid deformable kind');
  const preset=presets[kind];
  const position=coordinates(options.position,d,'position'), size=coordinates(options.size,d,'size');
  const resolution=coordinates(options.resolution,d,'resolution');
  const {mass=1,stiffness=preset.stiffness,damping=preset.damping,bend=preset.bend??0,
    bulk=preset.bulk??0,iterations=6,tearStrain,yieldStrain=preset.yieldStrain,
    creep=preset.creep??10,plasticLimit=.65,material=preset.material,layer,mask}=options;
  const velocity=coordinates(options.velocity===undefined?Array(d).fill(0):options.velocity,d,'velocity');
  for (const [n,name] of [[mass,'mass'],[stiffness,'stiffness'],[creep,'creep']]) scalar(n,name);
  for (const [n,name] of [[damping,'damping'],[bend,'bend'],[bulk,'bulk']]) scalar(n,name,true);
  if (yieldStrain!==undefined) scalar(yieldStrain,'yieldStrain');
  if (tearStrain!==undefined) scalar(tearStrain,'tearStrain');
  if (!(plasticLimit<1)) throw RangeError('Invalid deformable plasticLimit');
  scalar(plasticLimit,'plasticLimit');
  if (!Number.isInteger(iterations) || iterations<1 || iterations>24)
    throw RangeError('Expected 1–24 solver iterations');

  const axes=[],stride=[],spacing=[];
  let count=1;
  for (let k=0;k<d;k++) {
    const n=resolution[k];
    if (!Number.isInteger(n) || n<1 || (n===1 ? size[k]!==0 : size[k]<=0))
      throw RangeError('Invalid deformable resolution or span');
    stride.push(count);
    count*=n;
    if (n>1) axes.push(k);
    spacing.push(n===1 ? Infinity : size[k]/(n-1));
  }
  if (count<2 || count>1024) throw RangeError('Expected 2–1024 nodes');
  if ((preset.rank && axes.length!==preset.rank) || ((preset.solid || bulk) && axes.length!==d))
    throw RangeError('Invalid grid rank for '+kind);
  const shortest=Math.min(...spacing), {radius=shortest*.24}=options;
  if (scalar(radius,'radius')>shortest/2) throw RangeError('Deformable nodes overlap');

  const grid=[], positions=[], defaults=[];
  for (let i=0;i<count;i++) {
    const index=resolution.map((n,k)=>Math.floor(i/stride[k])%n);
    grid.push(index);
    const point=index.map((x,k)=>Math.fround(position[k]+(resolution[k]===1?0:x*spacing[k]-size[k]/2)));
    for (const k of axes) if (!Number.isFinite(point[k]) ||
        (index[k] && point[k]<=positions[i-stride[k]][k]))
      throw RangeError('Unrepresentable deformable node spacing');
    positions.push(point);
    if ((kind==='flag' && index[axes[0]]===0) ||
        (kind==='curtain' && index[axes[1]]===resolution[axes[1]]-1) ||
        (kind==='net' && axes.every(k=>index[k]===0 || index[k]===resolution[k]-1)) ||
        (kind==='rope' && i===0)) defaults.push(i);
  }
  const {pinned=defaults}=options;
  if (!Array.isArray(pinned) || pinned.length>=count ||
      Array.from(pinned).some(i=>!Number.isInteger(i) || i<0 || i>=count) || new Set(pinned).size!==pinned.length)
    throw RangeError('Expected unique pinned indices and at least one free node');
  const pins=new Set(pinned), share=scalar(mass/(count-pins.size),'node mass');
  const bodies=positions.map((p,i)=>({position:p,radius,mass:share,material,layer,mask,
    ...(pins.has(i)?{type:'fixed'}:{velocity,ccd:true})}));

  // Process each family of parallel edges and mirrored diagonals together.
  // A vertex-first sweep biases a symmetric squeeze into a twist.
  const families=Array.from({length:1<<d},()=>[]), bends=[], cells=[];
  for (let i=0;i<count;i++) {
    const index=grid[i];
    // Offset stencils cover edges, both shear diagonals and body diagonals.
    function neighbours(k,j,order,family) {
      if (k===d) {
        if (j>i) families[family].push([i,j,order]);
        return;
      }
      for (let delta=-1;delta<=1;delta++)
        if (index[k]+delta>=0 && index[k]+delta<resolution[k])
          neighbours(k+1,j+delta*stride[k],order+Math.abs(delta),family | (delta ? 1<<k : 0));
    }
    neighbours(0,i,0,0);
    if (bend) for (const k of axes) if (index[k]+2<resolution[k])
      bends.push([i,i+stride[k],i+2*stride[k]]);
    if ((!preset.solid && !bulk) || axes.some(k=>index[k]+1===resolution[k])) continue;
    // One simplex for every monotone path to the opposite corner. Adjacent
    // cells use the same diagonal on their shared face.
    for (const a of axes) for (const b of axes) if (a!==b) {
      const j=i+stride[a], k=j+stride[b];
      cells.push(d===2 ? [i,j,k] : [i,j,k,k+stride[3-a-b]]);
    }
  }
  return {kind,bodies,edges:families.flat(),bends,cells,stiffness,damping,bend,bulk,iterations,
    yieldStrain,creep,plasticLimit,tearStrain};
}
