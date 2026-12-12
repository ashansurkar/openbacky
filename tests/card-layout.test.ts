import {expect,test} from 'bun:test';
import {cardLayout,cardSizes,fieldIds,layoutBlocks,newCard,styleOf,templateFor,templates,wrapText,type Card} from '../src/lib/card/card-layout';
import {frames} from '../src/lib/card/card-frames';

// A stand-in for canvas text measurement: every character is half the font size wide.
const measure=(text:string,size:number)=>Array.from(text).length*size/2;
const blocksOf=(card:Card)=>layoutBlocks(card,(text,_font,size)=>measure(text,size));

test('words wrap at spaces and line breaks only, and a long word shrinks the block instead of splitting',()=>{
  expect(wrapText('Happy birthday dear Asha',300,40,measure)).toEqual({lines:['Happy birthday','dear Asha'],size:40});
  expect(wrapText('Day, date · time\nPlace',2000,30,measure).lines).toEqual(['Day, date · time','Place']);
  const long=wrapText('Supercalifragilistic',200,40,measure);
  expect(long.lines).toEqual(['Supercalifragilistic']);expect(long.size).toBe(20);
  // Devanagari words stay whole: conjuncts are never broken across lines.
  const hindi=wrapText('जन्मदिन की शुभकामनाएं',140,20,measure);
  expect(hindi.lines.join(' ')).toBe('जन्मदिन की शुभकामनाएं');
  for(const line of hindi.lines)expect(['जन्मदिन','की','शुभकामनाएं','जन्मदिन की','की शुभकामनाएं']).toContain(line);
  expect(wrapText('  \n ',300,40,measure).lines).toEqual([]);
});

test('every template fits its words inside the card at every size, centred under the photo',()=>{
  for(const template of templates)for(const size of Object.keys(cardSizes) as Card['size'][]){
    const card=newCard(template.id,size,{x:.5,y:.5}),{width,height}=cardSizes[size];
    card.texts.subtitle=card.texts.subtitle||'With love';card.texts.details=card.texts.details||'Saturday · 4 pm';
    const blocks=Object.values(blocksOf(card)),layout=cardLayout(card);
    expect(blocks.length,template.id+' '+size).toBe(3);
    const top=Math.min(...blocks.map(b=>b.y)),bottom=Math.max(...blocks.map(b=>b.y+b.height));
    expect(top,template.id+' '+size).toBeGreaterThanOrEqual(layout.textArea.top-1);
    expect(bottom,template.id+' '+size).toBeLessThanOrEqual(layout.textArea.bottom+1);
    expect(Math.abs((top+bottom)/2-(layout.textArea.top+layout.textArea.bottom)/2),template.id+' '+size).toBeLessThan(2);
    for(const block of blocks){expect(block.x).toBeGreaterThanOrEqual(0);expect(block.x+block.width).toBeLessThanOrEqual(width);}
    // Subtitle sits under the title, details under the subtitle.
    const [title,subtitle,details]=fieldIds.map(id=>blocksOf(card)[id]!);
    expect(subtitle.y).toBeGreaterThanOrEqual(title.y+title.height);expect(details.y).toBeGreaterThanOrEqual(subtitle.y+subtitle.height);
  }
});

test('moved words stay where they were put, and the words after them follow',()=>{
  const card=newCard('birthday','square',{x:.5,y:.5});
  const before=blocksOf(card);
  card.styles.title={y:500};
  const after=blocksOf(card);
  expect(after.title!.y).toBe(500);
  expect(after.subtitle!.y).toBe(500+after.title!.height+(styleOf(card,'subtitle').gap??0));
  expect(after.subtitle!.y).not.toBe(before.subtitle!.y);
  // An empty field is skipped; the next one follows the last visible block.
  card.texts.subtitle='';card.texts.details='Saturday';
  const skipped=blocksOf(card);expect(skipped.subtitle).toBeUndefined();expect(skipped.details!.y).toBeGreaterThan(500);
});

test('switching template or size keeps typed words, resets styles, and keeps drawings only on the same size',()=>{
  const card=newCard('birthday','square',{x:.3,y:.4});
  card.texts.title='Happy 5th, Asha';card.styles.title={size:90};card.strokes=[{color:'#ffffff',width:12,points:[1,2,3,4]}];
  const invitation=newCard('invitation','square',card.photo,card);
  expect(invitation.texts.title).toBe('Happy 5th, Asha');expect(invitation.texts.subtitle).toBe(templateFor('invitation').defaults.subtitle);
  expect(invitation.styles).toEqual({});expect(invitation.strokes).toHaveLength(1);expect(invitation.photo).toEqual({zoom:1,x:.3,y:.4});
  expect(invitation.background).toBe(templateFor('invitation').backgrounds[0].value);
  expect(newCard('invitation','story',card.photo,invitation).strokes).toEqual([]);
});

test('every sticker has a safe, square, bundled file, and every file is in the catalog',async()=>{
  const {readdirSync,readFileSync}=await import('node:fs');
  const {stickerLabels,stickerCategories}=await import('../src/lib/card/card-stickers');
  const files=readdirSync('static/stickers').filter(name=>name.endsWith('.svg')).map(name=>name.slice(0,-4)).sort();
  expect(files).toEqual(Object.keys(stickerLabels).sort());
  for(const group of stickerCategories)for(const key of group.keys)expect(files).toContain(key);
  expect(readFileSync('static/stickers/LICENSE.txt','utf8')).toContain('MIT License');
  for(const key of files){
    const svg=readFileSync('static/stickers/'+key+'.svg','utf8');
    // Served from openBacky's own origin, so nothing in them may run or reach elsewhere.
    expect(svg,key).not.toMatch(/<script|<foreignObject|javascript:|\son[a-z]+\s*=|<iframe|<image|href="(?!#)/i);
    expect(svg,key).toMatch(/^<svg width="1024" height="1024" viewBox="0 0 (\d+) \1"/);
  }
});

test('suggested stickers sit inside the card and clear of its words, at every size',async()=>{
  const {defaultStickers}=await import('../src/lib/card/card-layout');
  for(const template of templates)for(const size of Object.keys(cardSizes) as Card['size'][]){
    const {width,height}=cardSizes[size],card=newCard(template.id,size,{x:.5,y:.5});
    card.texts.subtitle=card.texts.subtitle||'With love';card.texts.details=card.texts.details||'Saturday · 4 pm';
    const blocks=Object.values(blocksOf(card)),stickers=defaultStickers(template.id,size);
    expect(card.stickers).toEqual(stickers);
    for(const item of stickers){
      const half=item.size/2,label=template.id+' '+size+' '+item.key;
      expect(item.x-half,label).toBeGreaterThanOrEqual(0);expect(item.y-half,label).toBeGreaterThanOrEqual(0);
      expect(item.x+half,label).toBeLessThanOrEqual(width);expect(item.y+half,label).toBeLessThanOrEqual(height);
      for(const block of blocks)expect(item.x+half<=block.x||item.x-half>=block.x+block.width||item.y+half<=block.y||item.y-half>=block.y+block.height,label+' over '+block.id).toBe(true);
    }
  }
});

test('stickers follow the template until changed, then stay and move with the size',()=>{
  const card=newCard('birthday','square',{x:.5,y:.5});
  expect(card.stickers.map(s=>s.key)).toEqual(['balloon','party-popper']);
  expect(newCard('festival','square',card.photo,card).stickers.map(s=>s.key)).toEqual(['diya-lamp','diya-lamp']);
  card.stickers=[{key:'crown',x:540,y:540,size:200,rotate:5}];
  const festival=newCard('festival','square',card.photo,card);expect(festival.stickers).toEqual(card.stickers);
  const story=newCard('festival','story',card.photo,festival);expect(story.stickers).toEqual([{key:'crown',x:540,y:960,size:200,rotate:5}]);
});

test('with any frame on any template and size, the words stay inside the card and clear of the frame',()=>{
  for(const frame of frames)for(const template of templates)for(const size of Object.keys(cardSizes) as Card['size'][]){
    const {width,height}=cardSizes[size],card=newCard(template.id,size,{x:.5,y:.5});
    card.frame={id:frame.id,colour:null};card.texts.subtitle=card.texts.subtitle||'With love';card.texts.details=card.texts.details||'Saturday · 4 pm';
    const layout=templateFor(template.id).layout(width,height),zones=frame.zones(width,height,layout.photo),label=frame.id+' '+template.id+' '+size;
    for(const block of Object.values(blocksOf(card))){
      expect(block.x,label).toBeGreaterThanOrEqual(0);expect(block.x+block.width,label).toBeLessThanOrEqual(width);
      expect(block.y,label).toBeGreaterThanOrEqual(0);expect(block.y+block.height,label).toBeLessThanOrEqual(height);
      for(const zone of zones)expect(block.x+block.width<=zone.x||block.x>=zone.x+zone.width||block.y+block.height<=zone.y||block.y>=zone.y+zone.height,label+' '+block.id+' over '+JSON.stringify(zone)).toBe(true);
    }
  }
});

test('frames follow the template until changed, then stay',()=>{
  const card=newCard('birthday','square',{x:.5,y:.5});
  expect(card.frame).toEqual({id:'confetti',colour:null});
  expect(newCard('festival','square',card.photo,card).frame).toEqual({id:'toran',colour:null});
  expect(newCard('thanks','square',card.photo,card).frame).toBeNull();
  card.frame={id:'ribbons',colour:'#c62828'};
  expect(newCard('festival','story',card.photo,card).frame).toEqual({id:'ribbons',colour:'#c62828'});
  card.frame=null;expect(newCard('festival','square',card.photo,card).frame).toBeNull();
});

test('the seasonal templates suggest their own words, colour, frame and stickers, and name no year',()=>{
  const birthday=newCard('birthday','square',{x:.5,y:.5});
  const christmas=newCard('christmas','square',birthday.photo,birthday);
  expect(christmas.texts).toEqual({title:'Merry Christmas',subtitle:'and a joyful New Year',details:'With love from all of us'});
  expect(christmas.background).toBe('#1d4a35');expect(christmas.frame).toEqual({id:'ribbons',colour:'#c9a85c'});
  expect(christmas.stickers.map(s=>s.key)).toEqual(['christmas-tree','wrapped-gift']);
  const newYear=newCard('new-year','square',christmas.photo,christmas);
  expect(newYear.texts).toEqual({title:'Happy New Year',subtitle:'Wishing you love, laughter and good health',details:'From our family to yours'});
  expect(newYear.background).toBe('#1b1838');expect(newYear.frame).toEqual({id:'confetti',colour:'gold'});
  expect(newYear.stickers.map(s=>s.key)).toEqual(['sparkles','party-popper']);
  const seasons=newCard('seasons','story',newYear.photo,newYear);
  expect(seasons.texts).toEqual({title:'Season’s greetings',subtitle:'Warm wishes for the year ahead',details:'From our family to yours'});
  expect(seasons.background).toBe('#f7f4ee');expect(seasons.frame).toEqual({id:'botanical',colour:'#6f8f6a'});
  expect(seasons.stickers.map(s=>s.key)).toEqual(['glowing-star','candle']);
  // On Story the confetti frame leaves 848 units: the default title and subtitle each stay on one line.
  const story=blocksOf(newCard('new-year','story',{x:.5,y:.5}));
  expect(story.title!.lines).toEqual(['Happy New Year']);expect(story.subtitle!.lines).toHaveLength(1);
  for(const id of ['christmas','new-year','seasons'] as const){
    const template=templateFor(id),frame=frames.find(f=>f.id===template.frame?.id);
    // A suggested colour the frame does not offer would be dropped silently.
    expect(frame?.colours.some(c=>c.value===template.frame?.colour),id).toBe(true);
    // These cards are sent as they are and stay in the picker all year, so their words name no year.
    for(const text of Object.values(template.defaults))expect(text,id).not.toMatch(/\b(19|20)\d\d\b/);
  }
});
