# meas.py <picture> x0 y0 x1 y1 [scale to 1536 wide] : how much there is at each fineness (std of luminance bands over the mean)
import sys, numpy as np
from PIL import Image, ImageFilter
def bands(path, box, wide=None):
    im=Image.open(path).convert('RGB')
    im=im.crop(box)
    a=np.asarray(im).astype(float)/255
    lum=a@[.2126,.7152,.0722]
    out=[];prev=lum
    for s in (0.7,1.4,2.8,5.6,11.2):
        L=Image.fromarray((lum*65535).astype('int32')) if 0 else None
        k=blur(lum,s); out.append(np.std(prev-k)); prev=k
    sat=a.max(-1)-a.min(-1)
    return lum.mean(), out, sat.mean(), np.percentile(lum,[1,50,99])
def blur(x,s):
    r=int(3*s+1); t=np.arange(-r,r+1); g=np.exp(-t*t/(2*s*s)); g/=g.sum()
    p=np.pad(x,r,mode='reflect')
    p=np.apply_along_axis(lambda v:np.convolve(v,g,'valid'),0,p); p=np.apply_along_axis(lambda v:np.convolve(v,g,'valid'),1,p)
    return p
R='<old worktrees>/.tools/crate-reference.png'
S='<old scratch folder>/goal/surface/shots/'
jobs=[(R,(885,230,1430,440)),(S+(sys.argv[1] if len(sys.argv)>1 else 'today-1.png'),(885,230,1430,440)),
(R,(925,130,1390,200)),(S+(sys.argv[1] if len(sys.argv)>1 else 'today-1.png'),(925,130,1390,200)),
(R,(1100,240,1260,300)),(S+(sys.argv[1] if len(sys.argv)>1 else 'today-1.png'),(1100,240,1260,300)),
(R,(830,130,905,215)),(S+(sys.argv[1] if len(sys.argv)>1 else 'today-1.png'),(830,130,905,215))]
for n,(p,b) in enumerate(jobs):
    m,o,s,q=bands(p,b)
    print(['panel','lid','plain','guard'][n//2].ljust(6),('goal' if p==R else 'ours'),'mean %.3f'%m,'bands/mean',' '.join('%.3f'%(x/m) for x in o),'sat %.3f'%s,'1/50/99 %.2f %.2f %.2f'%tuple(q))
