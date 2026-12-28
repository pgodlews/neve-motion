// Classes in the 20 m CROME 2024 pack. Stage and height are illustrative,
// with a fractional month starting at 1 on 1 January. Class 16 is OSM only.
export const ORCHARD=16;
const names={2:"Wheat",3:"Barley",4:"Oilseed rape",5:"Maize",6:"Oats or rye",7:"Root crops",8:"Legumes",16:"Orchard"};
const clamp=x=>Math.max(0,Math.min(1,x));
const peak=(m,a,b,c,d)=>clamp(Math.min((m-a)/(b-a),(d-m)/(d-c)));

export function season(kind,m) {
  const name=names[kind];
  let growth=0,flower=0,ripe=0;
  if (kind===ORCHARD) {
    flower=peak(m,3.9,4.5,5.2,5.8);
    ripe=peak(m,7.8,8.9,10,10.8);
  } else if (kind===4) {
    growth=peak(m,2,4.7,7.1,8);
    flower=peak(m,3.9,4.6,5.4,6.1);
    ripe=peak(m,6.5,7,7.5,8);
  } else if (kind===2 || kind===3 || kind===6) {
    const t=m+(kind===3 ? .48 : 0);
    growth=peak(t,2.5,6.1,8.1,8.9);
    ripe=peak(t,6.4,7.5,8.2,8.9);
  } else if (kind===5) {
    growth=peak(m,5,8.4,9.9,10.6);
    ripe=peak(m,9,9.7,10.1,10.6);
  } else if (kind===7 || kind===8) {
    growth=peak(m,4,6.7,8.2,kind===7 ? 10.5 : 9);
    if (kind===8) flower=peak(m,5,5.9,6.7,7.4);
  }
  const height=growth*(kind===5 ? 1.9 : kind===4 ? 1.18 : kind===7 ? .42 : .84);
  const stage=flower>.4 ? "in bloom" : ripe>.5 ? "ripening" : growth>.45 ? "growing" : "";
  return {name,stage,height,flower,ripe};
}

export function cropAt(tiles,e,n) {
  const i=Math.floor(e/1000),j=Math.floor(n/1000);
  return tiles.get("0:"+i+":"+j)?.crops?.[(249-Math.floor((n-j*1000)/4))*250+Math.floor((e-i*1000)/4)] ?? 0;
}

// Require several samples on the same side before showing a field name.
export function beside(tiles,{E,N,hx,hy},month) {
  for (const side of [-1,1]) {
    const votes=new Map();
    for (const d of [14,23,32]) for (const s of [0,12,24]) {
      const kind=cropAt(tiles,E+s*hx-side*d*hy,N+s*hy+side*d*hx);
      if (!names[kind]) continue;
      const count=(votes.get(kind)??0)+1;
      if (count===5) {
        const {name,stage}=season(kind,month);
        return [side>0 ? "←" : "",name,stage,side<0 ? "→" : ""].filter(Boolean).join(" ");
      }
      votes.set(kind,count);
    }
  }
  return "";
}
