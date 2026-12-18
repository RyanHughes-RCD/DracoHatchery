"""Turn the PixelLab part sprites into parts.js for the dragon generator page.
Anchors are in the sprite's original 64x64 coordinates, before flipping."""
import sys, json, base64, io
from PIL import Image
RAW = sys.argv[1]; OUT = sys.argv[2]
SCALE = dict(head=.6, neck=.55, torso=.9, leg=.55, tail=.72, wing=.75, crest=.42, charm=.38)
P = [
 # heads: j = where the neck joins
 ('head','Horned','A0',0,dict(j=(26,56))),
 ('head','Croc-jaw','A1',0,dict(j=(18,48))),
 ('head','Hatchling','A2',0,dict(j=(31,52))),
 ('head','Beaked','A3',0,dict(j=(27,55))),
 ('head','Ram','C4',0,dict(j=(20,54))),
 ('head','Unicorn','C5',0,dict(j=(30,56))),
 ('head','Eastern','C6',0,dict(j=(28,56))),
 # necks: b = torso end, t = head end
 ('neck','Stout','A4',0,dict(b=(20,54),t=(48,16))),
 ('neck','Serpent','A5',0,dict(b=(16,55),t=(50,13))),
 ('neck','Spined','A6',0,dict(b=(34,56),t=(51,19))),
 ('neck','Frilled','C14',0,dict(b=(32,58),t=(36,8))),
 ('neck','Ridged','C15',0,dict(b=(30,58),t=(36,6))),
 # torsos: n neck, t tail, f front leg, h hind leg, w wing root
 ('torso','Lizard','D0',0,dict(n=(54,22),t=(6,26),f=(50,38),h=(16,38),w=(32,20))),
 ('torso','Bull','D1',0,dict(n=(54,20),t=(6,24),f=(48,42),h=(16,42),w=(34,16))),
 ('torso','Armoured','D3',0,dict(n=(56,26),t=(6,30),f=(48,40),h=(16,40),w=(30,18))),
 ('torso','Round','D4',0,dict(n=(50,16),t=(6,38),f=(44,52),h=(16,52),w=(30,14))),
 ('torso','Spiked','D5',0,dict(n=(56,24),t=(5,36),f=(46,48),h=(16,46),w=(30,22))),
 # legs: a = hip/shoulder
 ('front','Clawed','C12',0,dict(a=(32,6))),('hind','Clawed','C13',0,dict(a=(36,6))),
 ('front','Lizard','D8',0,dict(a=(34,6))),('hind','Lizard','D9',0,dict(a=(38,6))),
 ('front','Pillar','D10',0,dict(a=(32,5))),('hind','Pillar','D11',0,dict(a=(34,5))),
 ('front','Lion','D12',0,dict(a=(32,5))),('hind','Lion','D13',0,dict(a=(38,5))),
 ('front','Raptor','B0',1,dict(a=(33,5))),('hind','Raptor','B1',1,dict(a=(36,5))),
 ('front','Stalker','B2',1,dict(a=(30,5))),('hind','Stalker','B3',1,dict(a=(32,5))),
 # tails: b = base
 ('tail','Spiked','A10',1,dict(b=(4,36))),
 ('tail','Arrow','A11',1,dict(b=(5,36))),
 ('tail','Club','A12',1,dict(b=(6,34))),
 ('tail','Fin','C7',1,dict(b=(4,48))),
 ('tail','Forked','C8',1,dict(b=(4,30))),
 ('tail','Stub','C9',1,dict(b=(12,10))),
 # wings: r = root
 ('wing','Bat','A13',1,dict(r=(8,50))),
 ('wing','Feathered','A14',1,dict(r=(6,50))),
 ('wing','Tattered','A15',1,dict(r=(7,48))),
 ('wing','Webbed','C11',1,dict(r=(9,56))),
 ('wing','Little','C10',0,dict(r=(46,40))),
 # element decorations (kept in colour)
 ('crest','Fire','B4',0,{}),('charm','Fire','B5',0,{}),
 ('crest','Water','B6',0,{}),('charm','Water','B7',0,{}),
 ('crest','Ice','B8',0,{}),('charm','Ice','B9',0,{}),
 ('crest','Plant','B10',0,{}),('charm','Plant','B11',0,{}),
 ('crest','Storm','B12',0,{}),('charm','Storm','B13',0,{}),
 ('crest','Shadow','B14',0,{}),('charm','Shadow','B15',0,{}),
]
out = {}
for cat, name, src, flip, an in P:
    im = Image.open(f'{RAW}/{src}.png').convert('RGBA')
    if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    s = SCALE['leg' if cat in ('front','hind') else cat]
    n = round(64*s)
    sm = im.resize((n,n), Image.BOX)
    px = sm.load()
    colour = cat in ('crest','charm')
    for y in range(n):
        for x in range(n):
            r,g,b,a = px[x,y]
            if a < 128: px[x,y] = (0,0,0,0); continue
            if not colour:
                l = round(.3*r+.59*g+.11*b); px[x,y] = (l,l,l,255)
            else: px[x,y] = (r,g,b,255)
    bb = sm.getbbox(); sm = sm.crop(bb)
    A = {}
    for k,(x,y) in an.items():
        if flip: x = 63-x
        A[k] = [round(x*s)-bb[0], round(y*s)-bb[1]]
    buf = io.BytesIO(); sm.save(buf,'PNG', optimize=True)
    out.setdefault(cat, []).append(dict(name=name, src=src, w=sm.width, h=sm.height, a=A,
        img='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()))
with open(OUT,'w') as f:
    f.write('const PARTS='+json.dumps(out,separators=(',',':'))+';\n')
print({k:len(v) for k,v in out.items()})
