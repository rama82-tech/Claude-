import os,math,numpy as np,subprocess,wave
from PIL import Image,ImageDraw,ImageFont
W,H=960,540;S=2;FPS=24;TOT=634
FB='/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf'
def F(sz):return ImageFont.truetype(FB,int(sz*S))
def hx(h):h=h.lstrip('#');return tuple(int(h[i:i+2],16) for i in (0,2,4))
PINK,PUR,INK,BG,ORG=map(hx,('#e91e8c','#7c4dff','#2a1840','#faf7fc','#ff8a1f'))
def ease(t):t=max(0,min(1,t));return 1-(1-t)**3
def back(t):
    t=max(0,min(1,t));c=1.70158;return 1+(c+1)*(t-1)**3+c*(t-1)**2
def grad(c1,c2,vertical=False):
    a=np.linspace(0,1,H*S if not vertical else W*S)[:,None]
    g=np.array(c1)*(1-a)+np.array(c2)*a
    arr=np.repeat(g[:,None,:],W*S,1) if not vertical else np.repeat(g[None],H*S,0)
    return Image.fromarray(arr.astype('uint8'))
def ctext(d,xy,s,sz,fill,anchor='mm'):d.text((xy[0]*S,xy[1]*S),s,font=F(sz),fill=fill,anchor=anchor)
def rr(d,box,r,fill,outline=None,w=0):d.rounded_rectangle([v*S for v in box],r*S,fill=fill,outline=outline,width=w*S)
def scaled_box(cx,cy,w,h,k):return (cx-w*k/2,cy-h*k/2,cx+w*k/2,cy+h*k/2)
def s12(t):  # t seconds 0..2.2
    im=Image.new('RGB',(W*S,H*S),BG);d=ImageDraw.Draw(im)
    k=back(t/.35);rr(d,scaled_box(480,270,780,420,k),22,(255,255,255),(230,220,240),2)
    if k>.9:
        d.rounded_rectangle([90*S,60*S,870*S,110*S],22*S,fill=(240,232,250))
        for i,c in enumerate((PINK,ORG,PUR)):d.ellipse([(115+i*26)*S,(77)*S,(131+i*26)*S,(93)*S],fill=c)
        rr(d,(300,70,660,100),14,(255,255,255))
        ctext(d,(480,85),'blender.learn',17,(150,130,175))
        ctext(d,(480,160),'Learn Blender. Make 3D.',46,INK)
        for i,(lab,c) in enumerate((('1  Learn',PUR),('2  Model',ORG),('3  Render',PINK))):
            kk=back((t-.35-i*.18)/.3);cx=250+i*230
            rr(d,scaled_box(cx,270,200,120,kk),18,c)
            if kk>.5:ctext(d,(cx,270),lab,32,(255,255,255))
        pulse=1+.05*math.sin(t*14) if t>1.0 else back((t-.9)/.3)
        rr(d,scaled_box(480,395,300,66,pulse),33,PINK)
        if pulse>.5:ctext(d,(480,395),'Start free',32,(255,255,255))
    return im.resize((W,H),Image.LANCZOS)
def s13(t):
    im=grad(PINK,PUR);d=ImageDraw.Draw(im)
    for i,(wd,y,sz) in enumerate((('Building',150,96),('real',270,130),('3D projects',400,96))):
        p=ease((t-i*.25)/.4);x=480+(1-p)*(900 if i%2==0 else -900)
        ctext(d,(x,y),wd,sz,(255,255,255))
    return im.resize((W,H),Image.LANCZOS)
def s14(t):
    im=Image.new('RGB',(W*S,H*S),INK);d=ImageDraw.Draw(im)
    k=back(t/.4)
    r=70*k;cx,cy=480,190
    d.ellipse([(cx-r)*S,(cy-r)*S,(cx+r)*S,(cy+r)*S],fill=ORG)
    r2=34*k;d.ellipse([(cx-r2)*S,(cy-r2)*S,(cx+r2)*S,(cy+r2)*S],fill=INK);r3=18*k;d.ellipse([(cx-r3)*S,(cy-r3)*S,(cx+r3)*S,(cy+r3)*S],fill=(255,255,255))
    if t>.3:ctext(d,(480,320),'Blender',84*ease((t-.3)/.3),(255,255,255))
    if t>.6:
        p=ease((t-.6)/.3);ctext(d,(480,385),'Free 3D for everyone',34*p,(215,200,240))
        pu=1+.04*math.sin(t*12);rr(d,scaled_box(480,460,300,64,pu*p),32,PINK);ctext(d,(480,460),'Download free',30*p,(255,255,255))
    return im.resize((W,H),Image.LANCZOS)
SEG=[(476,528,s12),(529,576,s13),(577,634,s14)]
os.makedirs('final',exist_ok=True)
rng=np.random.default_rng(1)
yy,xx=np.mgrid[0:H,0:W];vig=1-0.22*(((xx-W/2)/(W/2))**2+((yy-H/2)/(H/2))**2)
for f in range(1,TOT+1):
    if f<=475:
        src=f if f%2==1 else f-1
        im=Image.open(f'r/f_{src:04d}.png').convert('RGB')
        if 109<=f<=132:
            d=ImageDraw.Draw(im);d.rectangle([0,0,W,50],fill=(0,0,0));d.rectangle([0,H-50,W,H],fill=(0,0,0))
    else:
        for a,b,fn in SEG:
            if a<=f<=b:im=fn((f-a)/FPS);break
    a=np.asarray(im).astype(np.float32)*vig[...,None]+rng.normal(0,2.2,(H,W,1))
    Image.fromarray(np.clip(a,0,255).astype('uint8')).save(f'final/f_{f:04d}.png')
# audio
SR=44100;T=TOT/FPS;n=int(T*SR);au=np.zeros(n)
def add(t0,sig,g=1):
    i=int(t0*SR);j=min(n,i+len(sig));au[i:j]+=sig[:j-i]*g
def pluck(fq,d=.35):
    t=np.arange(int(d*SR))/SR;return (np.sin(2*np.pi*fq*t)+.4*np.sin(4*np.pi*fq*t))*np.exp(-t*9)
pent=[0,2,4,7,9,12,14,16];root=261.63;bpm=124;st=60/bpm/2
for i in range(int(T/st)):
    deg=pent[[0,2,4,5,4,2,3,1][i%8]+0 if i<len(pent)*100 else 0]
    add(i*st,pluck(root*2**(deg/12)*(1 if (i//16)%2==0 else 1.122)),.22)
for i in range(int(T/(st*2))):
    t=np.arange(int(.15*SR))/SR;add(i*st*2,np.sin(2*np.pi*(60+80*np.exp(-t*30))*t)*np.exp(-t*18),.5)
t=np.arange(n)/SR
for fq in (130.8,164.8,196):au+=.045*np.sin(2*np.pi*fq*t)*(.7+.3*np.sin(t*.9))
def noise(d,g,dec):
    m=int(d*SR);x=rng.normal(0,1,m);return x*np.exp(-np.arange(m)/SR*dec)*g
add(166/FPS,np.sin(2*np.pi*1500*np.arange(int(.06*SR))/SR)*np.exp(-np.arange(int(.06*SR))/SR*60),.6)
add(178/FPS,noise(.5,.35,6));add(181/FPS,pluck(880,.8),.4);add(181/FPS,noise(.6,.5,7))
add(252/FPS,noise(.4,.3,8));add(577/FPS,pluck(1046,1.0),.4)
au*=np.minimum(1,(T-t)/1.2);au/=np.abs(au).max()*1.15
w=wave.open('audio.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((au*32767).astype('<i2').tobytes());w.close()
subprocess.run('ffmpeg -y -loglevel error -framerate 24 -i final/f_%04d.png -i audio.wav -af loudnorm=I=-14:TP=-1.5 -c:v libx264 -pix_fmt yuv420p -crf 18 -c:a aac -b:a 160k -shortest blender_ad_16x9.mp4',shell=True,check=True)
subprocess.run('ffmpeg -y -loglevel error -i blender_ad_16x9.mp4 -vf "crop=304:540:328:0,scale=1080:1920:flags=lanczos" -c:a copy blender_ad_9x16.mp4',shell=True,check=True)
subprocess.run('ffmpeg -y -loglevel error -i blender_ad_16x9.mp4 -vf "crop=540:540:210:0,scale=1080:1080" -c:a copy blender_ad_1x1.mp4',shell=True,check=True)
print('ok')
