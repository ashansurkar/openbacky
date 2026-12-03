/** A cheap attention estimate for thumbnail positioning; manual edits always win. */
export function suggestFocalPoint(pixels:Uint8Array,width:number,height:number,channels:number){
  if(width<3||height<3||channels<3)return{x:.5,y:.5};
  const scores:{x:number;y:number;score:number}[]=[];
  const luminance=(x:number,y:number)=>{const offset=(y*width+x)*channels;return .2126*pixels[offset]+.7152*pixels[offset+1]+.0722*pixels[offset+2];};
  for(let y=1;y<height-1;y+=2)for(let x=1;x<width-1;x+=2){
    const index=(y*width+x)*channels,r=pixels[index],g=pixels[index+1],b=pixels[index+2],edge=Math.abs(luminance(x-1,y)-luminance(x+1,y))+Math.abs(luminance(x,y-1)-luminance(x,y+1));
    const saturation=Math.max(r,g,b)-Math.min(r,g,b);
    const portraitTop=height>width?1.12-.24*y/height:1;
    scores.push({x,y,score:(edge*.75+saturation*.3)*portraitTop});
  }
  scores.sort((a,b)=>b.score-a.score);
  const count=Math.max(1,Math.ceil(scores.length*.12));let weight=0,x=0,y=0;
  for(const point of scores.slice(0,count)){const value=point.score*point.score;weight+=value;x+=point.x*value;y+=point.y*value;}
  return weight>0?{x:Math.max(0,Math.min(1,x/(weight*(width-1)))),y:Math.max(0,Math.min(1,y/(weight*(height-1))))}:{x:.5,y:.5};
}
