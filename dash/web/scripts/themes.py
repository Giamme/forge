# Writes src/theme/themes.json, the built-in themes, from src/theme/tokens.json: Slate and Ember keep
# Forge's lightness for every neutral (so its contrast holds) with another hue, and set their own accent.
# Run: python3 -I scripts/themes.py src/theme/tokens.json src/theme/themes.json (theme/tokens.test.ts checks
# every built-in theme for WCAG AA after).
import json, math, sys
T = json.load(open(sys.argv[1]))
C = {t['name']: t['value'] for t in T['color']['tokens']}

def s2l(c): return c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)**2.4
def l2s(c): return 12.92*c if c <= 0.0031308 else 1.055*c**(1/2.4)-0.055
def hex2oklch(h):
    r,g,b=[s2l(int(h[i:i+2],16)/255) for i in (1,3,5)]
    l=0.4122214708*r+0.5363325363*g+0.0514459929*b
    m=0.2119034982*r+0.6806995451*g+0.1073969566*b
    s=0.0883024619*r+0.2817188376*g+0.6299787005*b
    l,m,s=[x**(1/3) for x in (l,m,s)]
    L=0.2104542553*l+0.7936177850*m-0.0040720468*s
    a=1.9779984951*l-2.4285922050*m+0.4505937099*s
    bb=0.0259040371*l+0.7827717662*m-0.8086757660*s
    return L, math.hypot(a,bb), math.degrees(math.atan2(bb,a))%360
def oklch2hex(L,Cc,H):
    a=Cc*math.cos(math.radians(H)); b=Cc*math.sin(math.radians(H))
    l=(L+0.3963377774*a+0.2158037573*b)**3
    m=(L-0.1055613458*a-0.0638541728*b)**3
    s=(L-0.0894841775*a-1.2914855480*b)**3
    r=4.0767416621*l-3.3077115913*m+0.2309699292*s
    g=-1.2684380046*l+2.6097574011*m-0.3413193965*s
    bl=-0.0041960771*l-0.7034186147*m+1.7076956152*s
    return '#'+''.join('%02x'%round(max(0,min(1,l2s(x)))*255) for x in (r,g,bl))

NEUTRAL=['desk','stage-bg','stage-body','stage-line','stage-major','stage-edge','stage-recess','module','module-2','panel-head',
 'key','key-hover','field','groove','glass','glass-dim','glass-off','term-black','term-white','term-bright-black','term-bright-white','glass-ink',
 'ink-strong','ink','ink-2','muted','rule','rule-2','tile-line','lamp-off','drop-zone','sev-p3']
def rehue(hexv, hue, k, floor):
    L,Cc,H=hex2oklch(hexv)
    f = floor if 0.08 < L < 0.9 else floor * 0.35
    return oklch2hex(L, max(Cc*k, f), hue)

def theme(tid, name, about, hue, k, floor, accent):
    out={'id':tid,'name':name,'about':about,'dark':{},'light':{}}
    for mode in ('dark','light'):
        for n in NEUTRAL:
            v=C[n][mode]
            if v.startswith('#'): out[mode][n]=rehue(v,hue,k,floor)
        for n,(L,Cc,H) in accent[mode].items(): out[mode][n]=oklch2hex(L,Cc,H)
    return out

themes=[{'id':'forge','name':'Forge','about':'Forge’s own: green-black steel and a cream accent.','dark':{},'light':{}}]
themes.append(theme('slate','Slate','Cool blue-grey with a blue accent.',255,1.0,0.018,{
  'dark':{'route':(0.80,0.11,255),'plate':(0.84,0.07,255),'route-ink':(0.17,0.02,255),'plate-ink':(0.17,0.02,255)},
  'light':{'warn-ink':(0.45,0.10,75),'route':(0.45,0.16,262),'plate':(0.30,0.06,262),'route-ink':(0.98,0.005,255),'plate-ink':(0.97,0.01,255)}}))
# So close to white there is no room for its blue: the hue came out as cyan.
themes[-1]['light'].update({'module':'#fcfdfe','key':'#ffffff','field':'#ffffff','panel-head':'#f6f8fb'})
themes.append(theme('ember','Ember','Warm charcoal and sand with an orange accent.',55,1.0,0.016,{
  'dark':{'route':(0.80,0.13,62),'plate':(0.86,0.06,75),'route-ink':(0.18,0.02,55),'plate-ink':(0.18,0.02,55)},
  'light':{'warn-ink':(0.45,0.10,75),'route':(0.50,0.15,42),'plate':(0.30,0.04,50),'route-ink':(0.98,0.006,70),'plate-ink':(0.97,0.01,70)}}))
# Quiet: a calm chat-app look. Pure greys (Forge's lightness, no hue), then its own surfaces and text,
# and a white (dark) or black (light) primary key.
quiet=theme('quiet','Quiet','',0,0.0,0.0,{'dark':{},'light':{}})
quiet['dark'].update({'desk':'#171717','module':'#212121','module-2':'#2a2a2a','panel-head':'#212121','key':'#2b2b2b',
  'key-hover':'#353535','field':'#262626','groove':'#191919','drop-zone':'#303030','ink-strong':'#ececec','ink':'#e3e3e3','ink-2':'#b4b4b4',
  'muted':'#a3a3a3','rule':'#2c2c2c','rule-2':'#424242','tile-line':'#363636','route':'#ececec','route-ink':'#171717','plate':'#d9d9d9',
  'plate-ink':'#171717','lamp-off':'#4a4a4a'})
quiet['light'].update({'desk':'#f9f9f9','module':'#ffffff','module-2':'#f4f4f4','panel-head':'#ffffff','key':'#ffffff',
  'key-hover':'#ececec','field':'#ffffff','groove':'#efefef','drop-zone':'#ececec','ink-strong':'#0d0d0d','ink':'#1f1f1f','ink-2':'#5d5d5d',
  'muted':'#676767','rule':'#e8e8e8','rule-2':'#d0d0d0','tile-line':'#dcdcdc','route':'#0d0d0d','route-ink':'#ffffff','plate':'#303030',
  'plate-ink':'#ffffff','lamp-off':'#c4c4c4','warn-ink':oklch2hex(0.45,0.10,75)})
themes.append(quiet)

# Beyond colour: each theme's shapes, sizes, type and emphasis (palettes.ts names every key).
SHARED={
 'slate':{'radius-plate':'4px','radius-small':'6px','radius-key':'8px','radius-panel':'12px','gutter':'8px',
  'size-panel-head':'38px','size-row':'38px',
  'text-item-weight':'600','text-screen-weight':'700','label-small-weight':'600',
  'emphasis-panels':'flat'},
 'quiet':{'font-display':'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  'radius-plate':'6px','radius-small':'8px','radius-key':'12px','radius-panel':'16px','gutter':'8px',
  'size-header':'48px','size-panel-head':'40px','size-row':'40px','size-key':'32px','size-key-large':'40px',
  'text-screen-size':'22px','text-screen-weight':'600','text-panel-weight':'600','text-item-weight':'500','text-row-weight':'400',
  'label-brand-face':'sans','label-brand-case':'none','label-brand-tracking':'normal','label-caps-face':'sans','label-caps-case':'none',
  'label-caps-tracking':'normal','label-caps-weight':'600',
  'shadow-key':'none','shadow-pop':'0 8px 28px rgba(0, 0, 0, 0.28)','shadow-float':'0 8px 28px rgba(0, 0, 0, 0.28)',
  'emphasis-panels':'flat'},
 'ember':{'radius-plate':'2px','radius-small':'2px','radius-key':'3px','radius-panel':'4px','gutter':'4px','space-1':'4.5px',
  'size-row':'40px','size-key':'32px','size-key-large':'40px',
  'text-screen-size':'22px','text-screen-weight':'700','text-panel-size':'17px','text-panel-weight':'700',
  'label-small-case':'uppercase','label-small-tracking':'0.06em','label-small-size':'11px','label-small-weight':'600',
  'label-plate-weight':'600','mono-readout-size':'14px',
  'emphasis-panels':'strong','emphasis-active-tab':'bold','emphasis-primary-key':'outlined','emphasis-lamps':'glow'},
}
ABOUT={'quiet':'A calm chat-app look: neutral greys, soft round corners, no frames, one plain font, a white or black primary key.',
 'slate':'Cool blue-grey with a blue accent, rounder, bolder titles, no frames.',
 'ember':'Warm charcoal and sand, square corners, strong frames, capital labels, glowing lamps, roomier rows.'}
for t in themes:
    if t['id'] in SHARED: t['shared']=SHARED[t['id']]; t['about']=ABOUT[t['id']]
json.dump({'themes':themes}, open(sys.argv[2],'w'), indent=1, ensure_ascii=False)
open(sys.argv[2],'a').write('\n')
