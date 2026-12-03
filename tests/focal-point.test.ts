import {test,expect} from 'bun:test';
import {suggestFocalPoint} from '../media-container/focal-point';

test('automatic thumbnail attention follows a distinct upper portrait subject',()=>{
  const width=32,height=64,pixels=new Uint8Array(width*height*3).fill(100);
  for(let y=7;y<21;y++)for(let x=10;x<22;x++){const index=(y*width+x)*3;pixels[index]=210;pixels[index+1]=142;pixels[index+2]=105;}
  const point=suggestFocalPoint(pixels,width,height,3);
  expect(point.x).toBeGreaterThan(.38);expect(point.x).toBeLessThan(.62);
  expect(point.y).toBeLessThan(.4);
  expect(suggestFocalPoint(new Uint8Array(0),0,0,3)).toEqual({x:.5,y:.5});
});
