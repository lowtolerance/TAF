const weapons={1:'Shotgun',2:'Super SG',4:'Nailgun',8:'Super NG',16:'Grenade',32:'Rocket',64:'Lightning',4096:'Axe'};
const extras=[[17,'Silver'],[18,'Gold'],[19,'Ring'],[20,'Pent'],[21,'Suit'],[22,'Quad']];
const gains=['health','armor','shells','nails','rockets','cells'];

export function textHUD(now=()=>performance.now()){
  let last,notice='',until=0;
  function observe(s){
    if(last && last.health>0 && s.health>0 && !s.intermission){
      const added=s.items & ~last.items;
      const item=extras.find(([bit])=>added & (1<<bit))?.[1] ??
        Object.entries(weapons).find(([mask])=>added & mask)?.[1];
      const key=gains.find(k=>s[k]>last[k]);
      if(item || key){
        notice=item?'Got '+item:'+'+(s[key]-last[key])+' '+key;
        until=now()+1400;
      }
    }else until=0;
    last=s;
  }
  function paint(screen,row,frags=0){
    const s=last??{},n=screen.cols-1;
    const hp=s.health??'?',armor=s.armor??'?',ammo=s.ammo??'?';
    let x=0;
    function put(t,fg){
      if(x>=n)return;
      const str=t.slice(0,n-x);
      screen.put(x,row,str,{fg,bg:0});
      x+=str.length;
    }
    const wide=n>=55;
    put((wide?'HP ':'H')+hp,hp<=25?9:10);
    put((wide?'  Armor ':' A')+armor,14);
    put((wide?'  Ammo ':' M')+ammo,ammo<=5?9:11);
    if(wide)put('  Frags '+frags,7);
    const gun=weapons[s.weapon]??'';
    if(gun)put(' '+gun,15);
    const tags=extras.filter(([bit])=>s.items & (1<<bit)).map(([,name])=>name);
    if(tags.length)put(' '+(tags.join(' ').length<n-x?tags.join(' '):tags.map(t=>t[0]).join('')),11);
    if(s.health>0 && !s.intermission){
      screen.set(screen.cols>>1,row>>1,'+',15,0);
      if(now()<until && row>=6)screen.put(0,0,notice.slice(0,n),{fg:11,bg:0});
    }
  }
  return {observe,paint};
}
