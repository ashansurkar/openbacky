"""Build approved openBacky assets. Dependencies: fonttools, Pillow; rsvg-convert.
First trace additionally uses OpenCV/numpy and the adjacent approved concept board.
"""
from pathlib import Path
import json, math, subprocess, hashlib, zipfile
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT=Path(__file__).resolve().parents[1]
TEAL='#116A63'; INK='#223131'; PAPER='#F7F5F0'
FONT=ROOT/'fonts/SourceSans3-Semibold.ttf'
MASTER=ROOT/'source/backy-path.json'

def trace():
    import cv2
    import numpy as np
    im=cv2.imread(str(ROOT.parent/'backy-approved-concept.png'))[180:650,200:1050]
    b,g,r=cv2.split(im)
    mask=((g.astype(float)>r*1.2)&(g.astype(float)>b*1.02)&(r<100)).astype('uint8')*255
    mask=cv2.threshold(cv2.GaussianBlur(mask,(5,5),.9),127,255,cv2.THRESH_BINARY)[1]
    contours,_=cv2.findContours(mask,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
    contours=[c for c in contours if cv2.contourArea(c)>100]
    x,y,w,h=cv2.boundingRect(max(contours,key=cv2.contourArea))
    commands=[]
    for contour in contours:
        pts=cv2.approxPolyDP(contour,3.5 if cv2.contourArea(contour)>10000 else 1.1,True)[:,0,:].astype(float)-[x-3,y-3]
        def direction(i):
            prev,here,nxt=pts[(i-1)%len(pts)],pts[i],pts[(i+1)%len(pts)]
            a,b=here-prev,nxt-here
            cosine=float(a@b)/(np.linalg.norm(a)*np.linalg.norm(b)+1e-8)
            direction=a/np.linalg.norm(a)+b/np.linalg.norm(b)
            return direction/(np.linalg.norm(direction)+1e-8) if cosine>.2 else np.zeros(2)
        commands.append(f'M{pts[0][0]:.2f},{pts[0][1]:.2f}')
        for i in range(len(pts)):
            j=(i+1)%len(pts);length=np.linalg.norm(pts[j]-pts[i])
            before=np.linalg.norm(pts[i]-pts[(i-1)%len(pts)])
            after=np.linalg.norm(pts[(j+1)%len(pts)]-pts[j])
            a=pts[i]+direction(i)*min(length,before)*.34
            b=pts[j]-direction(j)*min(length,after)*.34;c=pts[j]
            commands.append('C'+','.join(f'{n:.2f}' for n in [*a,*b,*c]))
        commands.append('Z')
    return {'width':w+6,'height':h+6,'path':' '.join(commands),'provenance':'Vector reconstruction of user-approved exec-1340a2a3-a34d-474f-9d41-7314b9c4c0e8.png; flat palette; subpixel contour smoothing; no generated texture.'}

if not MASTER.exists(): MASTER.write_text(json.dumps(trace(),indent=2)+'\n')
master=json.loads(MASTER.read_text());W=master['width'];H=master['height'];D=master['path']
def whale(color,transform=''):
    return f'<path fill="{color}" fill-rule="evenodd" d="{D}" transform="{transform}"/>'
def svg(width,height,content,title):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-label="{title}"><title>{title}</title>{content}</svg>\n'
def save(relative,data,png_width=None,png_height=None):
    p=ROOT/relative;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(data)
    if png_width or png_height:
        args=['rsvg-convert',str(p),'-o',str(p.with_suffix('.png'))]
        if png_width:args+=['-w',str(png_width)]
        if png_height:args+=['-h',str(png_height)]
        subprocess.run(args,check=True)

font=TTFont(FONT);glyphs=font.getGlyphSet();cmap=font.getBestCmap();upm=font['head'].unitsPerEm
text='openBacky';size=100;pilfont=ImageFont.truetype(str(FONT),size);text_width=pilfont.getlength(text)
paths=[]
for i,ch in enumerate(text):
    x=pilfont.getlength(text[:i+1])-pilfont.getlength(ch)
    pen=SVGPathPen(glyphs)
    glyphs[cmap[ord(ch)]].draw(TransformPen(pen,(size/upm,0,0,-size/upm,x,0)))
    paths.append(pen.getCommands())
wordpath=' '.join(paths)
def word(color,x,y,scale=1):return f'<path fill="{color}" d="{wordpath}" transform="translate({x} {y}) scale({scale})"/>'

for name,color in [('teal',TEAL),('graphite',INK),('white','#FFFFFF')]:
    save(f'marks/backy-{name}.svg',svg(W,H,whale(color),'Backy whale'),png_width=2048)
    # Path-only wordmarks are portable; no installed font is required.
    save(f'logos/wordmark-{name}.svg',svg(round(text_width+8),112,word(color,4,82),'openBacky'),png_width=1800)

for name,mark_color,text_color in [('primary',TEAL,INK),('reversed','#FFFFFF','#FFFFFF'),('graphite',INK,INK),('teal',TEAL,TEAL)]:
    mw=150;mh=H/W*mw;total=round(24+mw+26+text_width+24)
    content=whale(mark_color,f'translate(24 {(140-mh)/2}) scale({mw/W})')+word(text_color,24+mw+26,99)
    save(f'logos/openbacky-horizontal-{name}.svg',svg(total,140,content,'openBacky'),png_width=2400)
    content=whale(mark_color,f'translate({(500-250)/2} 24) scale({250/W})')+word(text_color,(500-text_width)/2,24+250*H/W+100)
    save(f'logos/openbacky-stacked-{name}.svg',svg(500,280,content,'openBacky'),png_width=1600)

# Square full-bleed background; platforms supply their own rounded mask.
# All foreground pixels sit inside the central radius-40% safe circle.
content=f'<rect width="1024" height="1024" fill="{TEAL}"/>'+whale('#FFFFFF',f'translate({(1024-696)/2} {(1024-696*H/W)/2}) scale({696/W})')
icon=svg(1024,1024,content,'openBacky app icon')
save('icons/app-icon.svg',icon)
for n in [16,32,48,64,96,128,180,192,256,512,1024]:
    p=ROOT/f'icons/app-icon-{n}.png'
    subprocess.run(['rsvg-convert',str(ROOT/'icons/app-icon.svg'),'-w',str(n),'-h',str(n),'-o',str(p)],check=True)
    im=Image.open(p).convert('RGB');im.save(p)
Image.open(ROOT/'icons/app-icon-256.png').save(ROOT/'icons/favicon.ico',sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
for n in [192,512]:
    Image.open(ROOT/f'icons/app-icon-{n}.png').save(ROOT/f'icons/maskable-{n}.png')
Image.open(ROOT/'icons/app-icon-180.png').save(ROOT/'icons/apple-touch-icon.png')
fg=whale('#FFFFFF',f'translate({(108-58)/2} {(108-58*H/W)/2}) scale({58/W})')
save('icons/android-adaptive-foreground.svg',svg(108,108,fg,'Backy adaptive foreground'),png_width=432)
save('icons/android-monochrome.svg',svg(108,108,fg,'Backy themed icon'),png_width=432)
save('icons/android-adaptive-background.svg',svg(108,108,f'<rect width="108" height="108" fill="{TEAL}"/>','Teal background'),png_width=432)

res=ROOT/'android/res'
def native(relative,content):
    p=res/relative;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(content+'\n')
vector=f'<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><group android:translateX="{(108-58)/2}" android:translateY="{(108-58*H/W)/2}" android:scaleX="{58/W}" android:scaleY="{58/W}"><path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{D}"/></group></vector>'
native('drawable/ic_launcher_foreground.xml',vector)
native('drawable/ic_launcher_monochrome.xml',vector)
native('values/colors.xml',f'<resources><color name="openbacky_icon_background">{TEAL}</color></resources>')
for version,mono in [('v26',''),('v33','<monochrome android:drawable="@drawable/ic_launcher_monochrome"/>')]:
    native(f'mipmap-anydpi-{version}/ic_launcher.xml','<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/openbacky_icon_background"/><foreground android:drawable="@drawable/ic_launcher_foreground"/>'+mono+'</adaptive-icon>')
for density,n in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    p=res/f'mipmap-{density}/ic_launcher.png';p.parent.mkdir(parents=True,exist_ok=True)
    subprocess.run(['rsvg-convert',str(ROOT/'icons/app-icon.svg'),'-w',str(n),'-h',str(n),'-o',str(p)],check=True)
    Image.open(p).convert('RGB').save(p)
ios=ROOT/'ios/AppIcon.appiconset';ios.mkdir(parents=True,exist_ok=True)
catalog={'images':[],'info':{'author':'openBacky','version':1}}
for idiom,points,scales in [('iphone',20,[2,3]),('iphone',29,[2,3]),('iphone',40,[2,3]),('iphone',60,[2,3]),('ipad',20,[1,2]),('ipad',29,[1,2]),('ipad',40,[1,2]),('ipad',76,[1,2]),('ipad',83.5,[2]),('ios-marketing',1024,[1])]:
    for scale in scales:
        n=round(points*scale);name=f'icon-{n}.png'
        subprocess.run(['rsvg-convert',str(ROOT/'icons/app-icon.svg'),'-w',str(n),'-h',str(n),'-o',str(ios/name)],check=True)
        Image.open(ios/name).convert('RGB').save(ios/name)
        catalog['images'].append({'idiom':idiom,'size':f'{points}x{points}','scale':f'{scale}x','filename':name})
(ios/'Contents.json').write_text(json.dumps(catalog,indent=2)+'\n')

# A shareable contact sheet; no previews are runtime assets.
sheet=Image.new('RGB',(1600,1260),PAPER);draw=ImageDraw.Draw(sheet)
titlefont=ImageFont.truetype(str(FONT),36);label=ImageFont.truetype(str(FONT),22)
draw.text((64,40),'openBacky · approved asset pack',font=titlefont,fill=INK)
def place(path,box,bg=None):
    x,y,w,h=box
    if bg:draw.rounded_rectangle((x,y,x+w,y+h),radius=18,fill=bg)
    im=Image.open(ROOT/path).convert('RGBA');im.thumbnail((w-40,h-40),Image.Resampling.LANCZOS)
    sheet.paste(im,(x+(w-im.width)//2,y+(h-im.height)//2),im)
draw.text((64,108),'Primary logo · Source Sans 3 Semibold, outlined',font=label,fill=INK)
place('logos/openbacky-horizontal-primary.png',(64,145,1472,240),'#FFFFFF')
draw.text((64,414),'Reversed logo',font=label,fill=INK)
place('logos/openbacky-horizontal-reversed.png',(64,451,1472,215),TEAL)
draw.text((64,700),'App icon · square master and platform mask previews',font=label,fill=INK)
place('icons/app-icon-512.png',(64,755,340,340))
im=Image.open(ROOT/'icons/app-icon-512.png').resize((270,270));mask=Image.new('L',(270,270));ImageDraw.Draw(mask).ellipse((0,0,269,269),fill=255);sheet.paste(im,(470,790),mask)
mask=Image.new('L',(270,270));ImageDraw.Draw(mask).rounded_rectangle((0,0,269,269),radius=60,fill=255);sheet.paste(im,(810,790),mask)
for n,x in [(16,1180),(24,1240),(32,1310),(48,1400)]:
    im=Image.open(ROOT/'icons/app-icon-1024.png').resize((n,n),Image.Resampling.LANCZOS);sheet.paste(im,(x,870));draw.text((x,940),str(n),font=label,fill=INK)
draw.text((64,1160),'Daylight Archive · Archive Fold · Harbour Fold Backy',font=label,fill=INK)
sheet.save(ROOT/'PREVIEW.png')
manifest={}
for p in sorted(ROOT.rglob('*')):
    if p.is_file() and p.name not in ['manifest.json','openbacky-assets.zip']:
        manifest[str(p.relative_to(ROOT))]={'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
(ROOT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('Built',len(manifest),'files')
