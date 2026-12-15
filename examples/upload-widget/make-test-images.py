"""Test images for e2e.mjs (Pillow): python3 make-test-images.py <folder>"""
import os, random, sys
from PIL import Image, ImageDraw
d = sys.argv[1] if len(sys.argv) > 1 else "test-images"
os.makedirs(d, exist_ok=True)
def scene(w,h,seed,label):
    random.seed(seed)
    img=Image.new("RGB",(w,h))
    g=ImageDraw.Draw(img)
    for y in range(h):
        g.line([(0,y),(w,y)],fill=(int(40+150*y/h),int(120+80*(1-y/h)),int(200-100*y/h)))
    for i in range(30):
        x,y=random.randint(0,w),random.randint(0,h); r=random.randint(w//40,w//12)
        g.ellipse([x-r,y-r,x+r,y+r],fill=(random.randint(0,255),random.randint(0,255),random.randint(0,255)))
    g.rectangle([0,0,w//10,h//10],fill=(255,0,0))  # red top-left marker
    g.text((w//2,h//2),label,fill="white")
    return img
scene(3000,2000,1,"big").save(f"{d}/big-3000x2000.jpg",quality=88)
for i in range(1,6): scene(1200,900,10+i,f"p{i}").save(f"{d}/photo{i}.jpg",quality=85)
# phone photo: stored 1200x800 landscape with EXIF orientation 6 -> shown 800x1200 portrait, red marker ends top-right
img=scene(1200,800,7,"exif6"); ex=Image.Exif(); ex[0x0112]=6; img.save(f"{d}/phone-exif6.jpg",exif=ex,quality=85)
# transparent PNG
p=Image.new("RGBA",(600,400),(0,0,0,0)); ImageDraw.Draw(p).ellipse([50,50,550,350],fill=(230,60,90,255)); p.save(f"{d}/transparent.png")
Image.new("RGB",(50,50),(0,128,0)).save(f"{d}/tiny-50.png")
open(f"{d}/not-a-photo.jpg","w").write("hello, I am a text file with a .jpg name\n")
open(f"{d}/notes.pdf","w").write("%PDF-1.4 fake")
# editor test: per-pixel colour noise (busy everywhere), 1000x800 PNG: blur / pixelate show up as lost detail
Image.frombytes("RGB",(1000,800),os.urandom(1000*800*3)).save(f"{d}/edit-noise.png")
# > 5 MB real PNG (random noise does not compress)
n=Image.frombytes("RGB",(1500,1300),os.urandom(1500*1300*3)); n.save(f"{d}/huge-noise.png")
for f in sorted(os.listdir(d)): print(f, os.path.getsize(f"{d}/{f}"))

# an animated GIF (6 frames, a square moving across) and a 2-page PDF: uploaded as they are
frames=[]
for i in range(6):
    fr=Image.new("RGB",(300,200),(30,30,60)); ImageDraw.Draw(fr).rectangle([20+i*40,70,80+i*40,130],fill=(240,200,40)); frames.append(fr)
frames[0].save(f"{d}/animated.gif",save_all=True,append_images=frames[1:],duration=120,loop=0)
pages=[((300,200),"1 0 0 rg 20 20 260 160 re f"),((200,300),"0 0 1 rg 20 20 160 260 re f")]
objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"]
for i,((w,h),draw) in enumerate(pages):
    objs.append("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Contents %d 0 R >>"%(w,h,4+2*i))
    objs.append("<< /Length %d >>\nstream\n%s\nendstream"%(len(draw),draw))
out,offs=b"%PDF-1.4\n",[]
for n,o in enumerate(objs,1):
    offs.append(len(out)); out+=b"%d 0 obj\n%s\nendobj\n"%(n,o.encode())
x=len(out); out+=b"xref\n0 %d\n0000000000 65535 f \n"%(len(objs)+1)
for o in offs: out+=b"%010d 00000 n \n"%o
out+=b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n"%(len(objs)+1,x)
open(f"{d}/doc.pdf","wb").write(out)
