"""Compose approved identity assets and real UI captures; never render fake controls."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageOps
import hashlib,json
ROOT=Path(__file__).resolve().parents[3]
OUT=Path(__file__).resolve().parents[1]
PAPER='#F7F5F0';INK='#223131';TEAL='#116A63';MINT='#DCEBE5';LINE='#DADFD7'
FONT=ROOT/'design/brand/final/fonts/SourceSans3-Semibold.ttf'
def face(size):return ImageFont.truetype(str(FONT),size)
def paste_fit(canvas,path,box):
 im=Image.open(path).convert('RGBA');im.thumbnail((box[2],box[3]),Image.Resampling.LANCZOS)
 canvas.paste(im,(box[0],box[1]),im);return im.size
def cover(path,size):return ImageOps.fit(Image.open(path).convert('RGB'),size,method=Image.Resampling.LANCZOS)
def logo(canvas,xy,width=190):
 path=ROOT/'design/brand/final/logos/openbacky-horizontal-primary.png'
 im=Image.open(path).convert('RGBA');im=im.resize((width,round(width*im.height/im.width)),Image.Resampling.LANCZOS);canvas.paste(im,xy,im)
assets=[]
labels=[('01-library','library','Your files.\nYour everyday life.'),('02-search','search','Find it.\nGet on with your day.'),('03-albums','album','Good moments.\nKept together.'),('04-viewer','viewer','Enjoy the\nlittle details.'),('05-sharing','sharing','You choose\nwho gets in.'),('06-own-storage','storage','More room.\nYour choice.')]
for filename,capture,title in labels:
 im=Image.new('RGB',(1080,1920),PAPER);d=ImageDraw.Draw(im);logo(im,(70,52),205)
 d.multiline_text((70,124),title,font=face(72),fill=INK,spacing=0)
 src=Image.open(OUT/'captures'/f'{capture}.png').convert('RGB')
 if capture=='storage':
  d.multiline_text((74,416),'Connect Backblaze B2.\nKeep one familiar library.',font=face(44),fill=TEAL,spacing=10)
  src.thumbnail((920,1000),Image.Resampling.LANCZOS);x=(1080-src.width)//2;y=706
  im.paste(src,(x,y))
  # The supporting mascot is the approved master, unchanged.
  paste_fit(im,ROOT/'design/brand/final/marks/backy-teal.png',(790,1590,180,90))
 else:
  src.thumbnail((900,1570),Image.Resampling.LANCZOS);x=(1080-src.width)//2;y=310
  im.paste(src,(x,y));d.rectangle((x-1,y-1,x+src.width,y+src.height),outline=LINE,width=1)
 im.save(OUT/(filename+'.png'),optimize=True);assets.append(filename+'.png')
# Feature graphic: a photographic archive, not a simulated app screen or device.
scale=2;im=Image.new('RGB',(1024*scale,500*scale),PAPER);d=ImageDraw.Draw(im)
def poly(points,fill):d.polygon([(x*scale,y*scale) for x,y in points],fill=fill)
poly([(456,105),(598,105),(626,72),(941,72),(974,105),(974,428),(456,428)],MINT)
poly([(941,72),(941,105),(974,105)],'#C2D8CE')
logo(im,(72*scale,100*scale),190*scale)
d.multiline_text((72*scale,180*scale),'Open your\narchive.',font=face(70*scale),fill=INK,spacing=0)
d.text((76*scale,370*scale),'Photos · Files · Sharing',font=face(24*scale),fill=TEAL)
for p,box in [(ROOT/'marketing-site/assets/family-beach.jpg',(486,137,218,258)),(ROOT/'marketing-site/assets/family-moment.jpg',(718,191,226,204))]:
 x,y,w,h=box;d.rectangle((x*scale-8,y*scale-8,(x+w)*scale+8,(y+h)*scale+8),fill='white');im.paste(cover(p,(w*scale,h*scale)),(x*scale,y*scale))
d.rounded_rectangle((718*scale,115*scale,944*scale,175*scale),radius=4*scale,fill='white')
d.rectangle((735*scale,131*scale,752*scale,157*scale),outline=TEAL,width=2*scale)
d.line((739*scale,138*scale,748*scale,138*scale),fill=TEAL,width=scale)
d.line((739*scale,144*scale,748*scale,144*scale),fill=TEAL,width=scale)
d.text((768*scale,128*scale),'Weekend plans',font=face(22*scale),fill=INK)
im.resize((1024,500),Image.Resampling.LANCZOS).save(OUT/'feature-graphic.png',optimize=True);assets.append('feature-graphic.png')
icon=Image.open(ROOT/'design/brand/final/icons/app-icon-512.png').convert('RGBA');assert icon.size==(512,512);icon.save(OUT/'app-icon.png',optimize=True);assets.append('app-icon.png')
# Contact sheet is for review only, never uploaded as a screenshot.
preview=Image.new('RGB',(1620,960),PAPER)
for i,(filename,_,_) in enumerate(labels):
 shot=Image.open(OUT/(filename+'.png'));shot.thumbnail((270,480),Image.Resampling.LANCZOS);preview.paste(shot,(i*270,480))
feature=Image.open(OUT/'feature-graphic.png');feature.thumbnail((820,400),Image.Resampling.LANCZOS);preview.paste(feature,(380,30))
icon=Image.open(OUT/'app-icon.png');icon.thumbnail((220,220),Image.Resampling.LANCZOS);preview.paste(icon.convert('RGB'),(90,110))
preview.save(OUT/'listing-preview.png',optimize=True)
manifest=[]
for name in assets:
 path=OUT/name;image=Image.open(path)
 manifest.append({'file':name,'size':image.size,'mode':image.mode,'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
(OUT/'manifest.json').write_text(json.dumps({'sourceCommit':'adc6fc0cc2f46a7109ed82f00a1f5778f0ef0422','uiCapture':'Actual built Svelte app with disposable sample data; not native Android qualification','font':'Source Sans 3 Semibold','palette':[PAPER,INK,TEAL,MINT],'assets':manifest},indent=2)+'\n')
print('Rendered 8 upload assets and listing-preview.png')
