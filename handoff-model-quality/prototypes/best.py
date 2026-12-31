# the crate with today's layers, used by somebody who knows them
import json,sys
size=int(sys.argv[1]) if len(sys.argv)>1 else 2048
s=json.load(open('high-today.json'))
s['world']={'light':'studio','strength':0.62,'exposure':1.05,'background':'#38393a','ground':'floor'}
F=lambda f,**k:{ 'by':'formula','scale':0.01,'formula':f,**k}
# x, y, z in cm. c is how gone the paint is: by edges, by large patches, torn by a finer noise
FIELD="""n = noise(x*0.22, y*0.22, z*0.22, 6)
m = noise(x*1.1 + 7, y*1.1, z*1.1, 5)
c = edge*1.05 + (n - 0.5)*1.5 + (m - 0.5)*0.55
"""
green='#54664f'
paint=[
 {'kind':'noise','name':'Old metal','scale':0.018,'detail':6,'contrast':0.75,'color':'#c4c5c6','color2':'#6a6b6c','roughness':0.3,'roughness2':0.52,'metalness':1,'height':0.0001},
 {'kind':'noise','name':'Metal grain','scale':0.0016,'detail':2,'contrast':0.2,'color':'#ffffff','color2':'#3a3a3a','blend':'overlay','opacity':0.35,'height':0.00004},
 {'kind':'noise','name':'Paint','scale':0.05,'detail':6,'contrast':0.1,'color':'#5a6d55','color2':'#46573f','roughness':0.5,'roughness2':0.62,'metalness':0,'height':0,
  'mask':F(FIELD+'smooth(0.80 - a*0.4, 0.765 - a*0.4, c)',a=0.45)},
 {'kind':'fill','name':'Paint is thick','height':0.0005,'mask':F(FIELD+'smooth(0.80 - a*0.4, 0.765 - a*0.4, c)',a=0.45)},
 {'kind':'fill','name':'Thin paint','color':'#93a08e','opacity':0.7,'roughness':0.45,'height':0,'mask':F(FIELD+'t = 0.765 - a*0.4; smooth(t - 0.05, t, c)*smooth(t + 0.03, t + 0.01, c)',a=0.45)},
 {'kind':'noise','name':'Paint grain','scale':0.0018,'detail':2,'contrast':0.1,'color':'#ffffff','color2':'#000000','blend':'soft','opacity':0.22,'height':0.00005,'roughness':0.42,'roughness2':0.72,'mask':F('metal < 0.5')},
 {'kind':'noise','name':'Rust','scale':0.008,'detail':6,'contrast':0.45,'color':'#8a4a22','color2':'#3c2016','roughness':0.95,'roughness2':0.85,'metalness':0,'height':0.0004,
  'mask':F(FIELD+'t = 0.70 - a*0.4; r = noise(x*0.16+31, y*0.16, z*0.16, 3); f = noise(x*2.2, y*2.2, z*2.2, 4); smooth(0.50, 0.54, r + (f-0.5)*0.5)*smooth(t, t+0.05, c)*smooth(t + 0.42, t + 0.3, c)',a=0.45)},
 {'kind':'noise','name':'Rust stain','scale':0.02,'detail':5,'color':'#7a4a2c','color2':'#5a3a26','opacity':0.42,'roughness':0.8,'height':0,
  'mask':F(FIELD+'r = noise(x*0.16+31, y*0.16, z*0.16, 3); w = noise(x*1.4, y*0.12, z*1.4, 5); smooth(0.47, 0.56, r)*smooth(0.22, 0.52, c + (w-0.5)*0.9)*(metal < 0.5)')},
 {'kind':'fill','name':'Grime','color':'#1f1c17','opacity':0.72,'roughness':0.85,'height':0,'mask':F('f = noise(x*0.9, y*0.35, z*0.9, 6); smooth(0.22, 0.8, hollow + (f-0.5)*0.55)')},
 {'kind':'noise','name':'Dust','scale':0.03,'detail':6,'color':'#a39a86','color2':'#8d8470','opacity':0.3,'roughness':0.95,'height':0,'mask':F('f = noise(x*0.5, y*0.5, z*0.5, 7); smooth(0.55, 0.95, ny)*smooth(0.35, 0.75, f)')},
 {'kind':'scratches','name':'Long scratches','scale':0.09,'amount':0.13,'width':0.0006,'color':'#b9bdb8','roughness':0.4,'metalness':0.6,'height':-0.0001},
 {'kind':'scratches','name':'Short scratches','scale':0.03,'amount':0.07,'width':0.0005,'color':'#9aa394','roughness':0.45,'seed':4,'height':-0.0001,'opacity':0.8},
 {'kind':'speckle','name':'Pecks','scale':0.012,'amount':0.12,'width':0.16,'vary':0.9,'angular':0,'color':'#23221d','opacity':0.7,'height':0},
]
steel=[
 {'kind':'noise','name':'Worn by hands','scale':0.05,'detail':6,'contrast':0.2,'color':'#8d8d8c','color2':'#545453','roughness':0.34,'roughness2':0.56,'metalness':1,'height':0},
 {'kind':'noise','name':'Grain','scale':0.0014,'detail':2,'contrast':0.15,'color':'#ffffff','color2':'#000000','blend':'overlay','opacity':0.4,'height':0.00006},
 {'kind':'fill','name':'Dark in hollows','color':'#1c1b19','opacity':0.75,'roughness':0.8,'metalness':0.3,'height':0,'mask':F('f = noise(x*0.8, y*0.8, z*0.8, 6); smooth(0.3, 0.8, hollow + (f-0.5)*0.6)')},
 {'kind':'fill','name':'Bright edges','color':'#e4e4e2','roughness':0.22,'metalness':1,'height':0,'opacity':0.9,'mask':F('f = noise(x*1.6, y*1.6, z*1.6, 6); g = noise(x*0.3, y*0.3, z*0.3, 3); smooth(0.62, 0.78, edge + (f-0.5)*0.7 + (g-0.5)*0.5)')},
 {'kind':'scratches','name':'Scratches','scale':0.06,'amount':0.2,'width':0.0004,'color':'#d9d9d6','roughness':0.3,'height':-0.00008,'opacity':0.8},
 {'kind':'scratches','name':'Fine scratches','scale':0.02,'amount':0.3,'width':0.0003,'color':'#bfbfbc','roughness':0.35,'height':0,'opacity':0.5,'seed':5},
 {'kind':'speckle','name':'Pits','scale':0.009,'amount':0.2,'width':0.2,'vary':0.9,'color':'#1a1918','opacity':0.7,'height':-0.0002},
]
s['materials']['Crate paint']={'color':'#a9abad','metalness':1,'roughness':0.36,'size':size,'layers':paint}
s['materials']['Steel']={'color':'#7b7b7a','metalness':1,'roughness':0.42,'size':1024,'layers':steel}
s['materials']['Rubber']={'color':'#2a2a2a','metalness':0.6,'roughness':0.5,'size':512,'layers':steel[1:]}
def go(o):
    for one in o:
        if one['name']=='Shell':
            one['paint']['size']=size
            hz=one['paint']['layers'][0]
            hz['mask'][1]=F('n = noise(x*0.22, y*0.22, z*0.22, 6); m = noise(x*0.9 + 3, y*0.9, z*0.9, 6); smooth(0.30, 0.34, m*0.6 + n*0.4) * (metal < 0.5)')
            hz['height']=0.0001
        go(one.get('children',[]))
go(s['objects'])
json.dump(s,open('best-%d.json'%size,'w'),indent=1)
