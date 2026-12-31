(() => {
  'use strict';
  const MAX_METRES=4000, PAD=34, HIT=PAD+9, RAD=Math.PI/180;
  const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
  function distance(a,b){
    const h=Math.sin((a.lat-b.lat)*RAD/2)**2+
      Math.cos(a.lat*RAD)*Math.cos(b.lat*RAD)*Math.sin((a.lon-b.lon)*RAD/2)**2;
    return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
  }

  // Keep every pair within 4 km, so a chain of stops cannot join distant areas.
  // Geographic order keeps the result independent of click order and map zoom.
  function groupRows(rows){
    const groups=[];
    const valid=rows.filter(r=>Number.isFinite(r.loc?.lat)&&Number.isFinite(r.loc?.lon));
    valid.sort((a,b)=>a.loc.lon-b.loc.lon||a.loc.lat-b.loc.lat);
    for(const row of valid){
      let best=null,limit=MAX_METRES;
      for(const group of groups){
        if(group[0].day!==row.day)continue;
        let farthest=0;
        for(const member of group){
          farthest=Math.max(farthest,distance(member.loc,row.loc));
          if(farthest>limit)break;
        }
        if(farthest<=limit){best=group;limit=farthest;}
      }
      if(best)best.push(row);else groups.push([row]);
    }
    return groups;
  }

  function hull(points){
    const sorted=points.slice().sort(([x,y],[u,v])=>x-u||y-v)
      .filter(([x,y],i,a)=>!i||x!==a[i-1][0]||y!==a[i-1][1]);
    if(sorted.length<=2)return sorted;
    function side(path){
      const out=[];
      for(const p of path){
        while(out.length>1&&cross(out[out.length-2],out[out.length-1],p)<=0)out.pop();
        out.push(p);
      }
      out.pop();
      return out;
    }
    return side(sorted).concat(side(sorted.reverse()));
  }

  // Offset each hull edge and join the outward normals with circular arcs.
  function trace(ctx,ring){
    ctx.beginPath();
    const n=ring.length;
    if(n===1)ctx.arc(...ring[0],PAD,0,Math.PI*2);
    else {
      const normals=ring.map(([x,y],i)=>{
        const [u,v]=ring[(i+1)%n];
        return Math.atan2(x-u,v-y);
      });
      ring.forEach(([x,y],i)=>ctx.arc(x,y,PAD,normals[(i+n-1)%n],normals[i]));
    }
    ctx.closePath();
    ctx.fill();ctx.stroke();
  }

  // Test the same padded hull in CSS pixels, independently of canvas scaling.
  function contains(ring,x,y){
    let inside=ring.length>=3;
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      if(cross(a,b,[x,y])<0)inside=false;
      const dx=b[0]-a[0],dy=b[1]-a[1],u=x-a[0],v=y-a[1];
      const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy||1)));
      if((u-t*dx)**2+(v-t*dy)**2<=HIT*HIT)return true;
    }
    return inside;
  }

  function create(){
    let groups=[],areas=[];
    return {
      set(rows){groups=groupRows(rows);areas=[];},
      draw(ctx,pixel,w,h,editing){
        areas=[];
        if(!groups.length)return;
        ctx.save();
        ctx.fillStyle=editing?'rgba(109,53,212,.10)':'rgba(109,53,212,.15)';
        ctx.strokeStyle='#6d35d4';ctx.lineWidth=2.5;
        for(const rows of groups){
          const points=rows.map(({loc})=>pixel(loc.lon,loc.lat));
          if(points.every(([x])=>x< -HIT)||points.every(([x])=>x>w+HIT)||
             points.every(([,y])=>y< -HIT)||points.every(([,y])=>y>h+HIT))continue;
          const ring=hull(points);
          trace(ctx,ring);
          areas.push({rows,points,ring});
        }
        ctx.restore();
      },
      hit(x,y){
        let found=null,nearest=Infinity;
        for(const {rows,points,ring} of areas){
          if(!contains(ring,x,y))continue;
          for(const [u,v] of points){
            const d=(x-u)**2+(y-v)**2;
            if(d<nearest){found=rows;nearest=d;}
          }
        }
        return found;
      }
    };
  }
  window.VisitAreas={create};
})();
