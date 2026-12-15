from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
import json,hashlib,shutil
root=Path('examples/phase2');assets=[]
text='Simpresentary 動きで、つながる。構造から、伝わる一枚へ。状態・時間・視点をひとつのモデルで。通常経路 障害発生 経路変更 復旧 詳細 情報の流れ 制御 拠点 東京 大阪 福岡 状態分岐 履歴復元 最新の仕様を、同じ描画で。固定表示 世界座標 非公開原稿これは表示されません 日本語とrich text結合文字 é 日本語あいうえおサンプル 始点 終点 動作確認 静止画 次へ 戻る 進行中 色 補間 写真 図解' 
def add(id,data,ext,mime,**extra):
 h=hashlib.sha256(data).hexdigest();path='assets/'+h+'.'+ext;(root/path).write_bytes(data);a=dict(id=id,path=path,sha256=h,bytes=len(data),mime=mime,**extra);assets.append(a);return id
font=TTFont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',fontNumber=0,recalcTimestamp=False)
opts=subset.Options();opts.flavor='woff2';sub=subset.Subsetter(options=opts);sub.populate(unicodes=list(set(range(32,127))|set(range(0x3040,0x3100))|set(range(0x3000,0x3040))|{ord(c) for c in text}|{0x301,0xe9}));sub.subset(font)
for record in font['name'].names:
 if record.nameID in [1,2,3,4,6,16,17]:
  value='Simpresentary Sample Sans' if record.nameID not in [2,17] else 'Regular'
  record.string=value.encode(record.getEncoding(),errors='replace')
font.flavor='woff2';tmp=root/'subset.woff2';font.save(tmp);add('jp',tmp.read_bytes(),'woff2','font/woff2',fontFamily='Simpresentary Sample Sans',license='SIL OFL 1.1; see FONT-LICENSE.txt');tmp.unlink()
emoji=TTFont('/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',recalcTimestamp=False);opt=subset.Options();sub=subset.Subsetter(options=opt);sub.populate(text='😀👍');sub.subset(emoji);
for record in emoji['name'].names:
 if record.nameID in [1,3,4,6,16]:record.string='Simpresentary Sample Emoji'.encode(record.getEncoding(),errors='replace')
emoji.flavor='woff2';tmp=root/'emoji.woff2';emoji.save(tmp);add('emoji',tmp.read_bytes(),'woff2','font/woff2',fontFamily='Simpresentary Sample Emoji',license='SIL OFL 1.1; see FONT-LICENSE.txt');tmp.unlink()
(root/'FONT-LICENSE.txt').write_text(Path('/usr/share/doc/fonts-noto-cjk/copyright').read_text()+'\n\n'+Path('/usr/share/doc/fonts-noto-color-emoji/copyright').read_text())
svg=b'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><title>Ready</title><circle cx="48" cy="48" r="44" fill="#e26a36"/><path d="M28 50 L43 65 L70 30" fill="none" stroke="#ffffff" stroke-width="8"/></svg>';add('mark',svg,'svg','image/svg+xml')
# A small authored raster pattern, no external image service.
from PIL import Image,ImageDraw
im=Image.new('RGB',(160,100),'#ccdcd1');dr=ImageDraw.Draw(im);dr.rectangle((0,65,160,100),fill='#324e45');dr.ellipse((100,12,130,42),fill='#e9a963');dr.polygon([(15,70),(55,20),(95,70)],fill='#769789');tmp=root/'pattern.png';im.save(tmp);add('raster',tmp.read_bytes(),'png','image/png');tmp.unlink()
def shape(id,x,y,w,h,color,**extra):return dict(id=id,kind='shape',base=dict(x=x,y=y,width=w,height=h,color=color,**extra.pop('base',{})),**extra)
def label(id,x,y,w,h,value,size=24,space='world',**extra):return dict(id=id,kind='text',space=space,base=dict(x=x,y=y,width=w,height=h,text=value,color=extra.pop('color','#243e36'),fontSize=size,lineHeight=1.5),paint={'fontId':'jp',**extra.pop('paint',{})},**extra)
objects=[dict(id='camera',kind='camera'),shape('background',0,0,1280,720,'#f3f2ec',space='world',order=0),
 label('heading',72,56,1100,110,'動きで、つながる。',64,space='screen',order=100),label('subtitle',76,165,1100,55,'状態・時間・視点をひとつのモデルで。',26,space='screen',order=100),
 label('brand',80,650,750,40,'SIMPRESENTARY  /  A SHARED RENDERING MODEL',17,space='screen',order=100),
 label('phase',1040,64,160,42,'PHASE 2',22,space='screen',order=100,paint={'fontWeight':700}),
 dict(id='network',kind='group',order=10,base=dict(width=1280,height=720),referenceSize=dict(width=1280,height=720)),
 dict(id='route',kind='path',parentId='network',order=1,base=dict(width=1280,height=720,color='#9caf9e',strokeWidth=5),paint={'points':[{'x':260,'y':430},{'x':1020,'y':430}]}),
 shape('tokyo',140,345,240,170,'#ffffff',parentId='network',order=10,base={'radius':22,'strokeWidth':1},paint={'stroke':'#c5d0c4'}),
 shape('osaka',520,345,240,170,'#ffffff',parentId='network',order=10,base={'radius':22,'strokeWidth':1},paint={'stroke':'#c5d0c4'}),
 shape('fukuoka',900,345,240,170,'#ffffff',parentId='network',order=10,base={'radius':22,'strokeWidth':1},paint={'stroke':'#c5d0c4'}),
 dict(id='packet',kind='shape',parentId='network',order=20,base={'x':-10,'y':-10,'width':20,'height':20,'color':'#e16a37'},paint={'shape':'ellipse'},pathBinding={'pathId':'route','rotate':False}),
 dict(id='icon',kind='svg',space='screen',order=100,assetId='mark',base={'x':1170,'y':647,'width':30,'height':30}),
 dict(id='picture',kind='image',parentId='network',order=11,assetId='raster',base={'x':580,'y':458,'width':120,'height':40}),
]
for id,x,name,subline in [('tokyo',178,'東京','SOURCE'),('osaka',558,'大阪','CONNECT'),('fukuoka',938,'福岡','DESTINATION')]:
 a=label(id+'-text',x,370,180,55,name,36,order=12);a.pop('space');a['parentId']='network';objects.append(a)
 a=label(id+'-sub',x,428,180,30,subline,16,color='#738579',order=12);a.pop('space');a['parentId']='network';objects.append(a)
objects.append(label('caption',80,560,1090,70,'構造から、伝わる一枚へ。 😀 e\u0301',30,space='screen',order=100,paint={'spans':[{'start':0,'end':3,'color':'#de6634','weight':700}]}))
def anim(id,target,prop,a,b,duration=1500000,**kw):return dict(id=id,targetId=target,durationUs=duration,tracks=[dict(property=prop,keys=[{'offsetUs':0,'value':a},{'offsetUs':duration,'value':b,'easing':'linear'}])],**kw)
animations=[anim('flow','packet','pathProgress',0,1,2000000,scope='Session'),
 anim('pan','camera','centerX',640,740,count=1,scope='State',historyTimePolicy='restore'),
 anim('zoom','camera','zoom',1,1.2,count=1,scope='State'),anim('rotate','camera','rotationDeg',0,-4,count=1,scope='State'),
 anim('move','tokyo','x',140,200,count=1,scope='Session'),
 anim('target','tokyo','x',140,260,count=1,scope='Session'),
 dict(id='add',targetId='tokyo',durationUs=1800000,scope='Session',alternate=True,tracks=[{'property':'x','composition':'Add','keys':[{'offsetUs':0,'value':0},{'offsetUs':1800000,'value':12}]}]),
 dict(id='multiply',targetId='tokyo',durationUs=2500000,scope='Session',alternate=True,tracks=[{'property':'scaleY','composition':'Multiply','keys':[{'offsetUs':0,'value':1},{'offsetUs':2500000,'value':1.04}]}])]
project={'schemaVersion':1,'projectId':'phase2-network','entryStateId':'intro','logicalViewport':{'width':1280,'height':720},'assets':assets,'objects':objects,'animations':animations,'events':[{'id':'retarget','fields':{}},{'id':'branch','fields':{}}],'variables':[{'id':'choice','type':'number','initial':0}],
 'states':[{'id':'intro','entry':[{'op':'start','id':id} for id in ['flow','add','multiply','move']],'on':[{'event':'retarget','actions':[{'op':'retarget','id':'target'}]}],'transitions':[{'id':'next','event':'next','target':'focus'},{'id':'detail','event':'branch','target':'detail'}]},
 {'id':'focus','entry':[{'op':'start','id':id}for id in ['pan','zoom','rotate']],'transitions':[{'id':'next','event':'next','target':'failure'}]},
 {'id':'failure','entry':[{'op':'set-object','id':'osaka','property':'color','value':{'literal':'#edb08c'}}],'transitions':[{'id':'next','event':'next','target':'recovery'}]},
 {'id':'detail','transitions':[{'id':'merge','event':'next','target':'focus','guard':{'op':'eq','left':{'variable':'choice'},'right':{'literal':0}}}]},
 {'id':'recovery','entry':[{'op':'set-object','id':'osaka','property':'color','value':{'literal':'#ffffff'}}],'transitions':[{'id':'again','event':'next','target':'focus'}]}],
 'visuals':[{'id':'return','durationUs':500000,'targets':['tokyo','osaka','camera']}],'budget':{'boundaries':64}}
(root/'project.simpresentary.json').write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n')
# A pure finite trace demonstrates the positive Reverse case separately from the infinite Session loop.
reverse={'schemaVersion':1,'projectId':'phase2-reverse','entryStateId':'a','logicalViewport':{'width':640,'height':360},'objects':[shape('box',80,130,100,100,'#e16a37')],'animations':[anim('move','box','x',80,460,1000000,count=1,scope='State')],'states':[{'id':'a','transitions':[{'id':'ab','event':'next','target':'b'}]},{'id':'b','entry':[{'op':'start','id':'move'}]}],'visuals':[{'id':'return','durationUs':500000,'targets':['box']}]}
(root/'reverse').mkdir(exist_ok=True)
(root/'reverse'/'project.simpresentary.json').write_text(json.dumps(reverse,indent=2)+'\n')
lifecycle={'schemaVersion':1,'projectId':'phase2-lifecycle','entryStateId':'a','logicalViewport':{'width':640,'height':360},'objects':[shape('template',80,130,100,100,'#458773'),shape('created',300,130,100,100,'#458773',initial=False)],'states':[{'id':'a','transitions':[{'id':'ab','event':'next','target':'b'}]},{'id':'b','entry':[{'op':'create','id':'created','templateId':'template'},{'op':'set-object','id':'created','property':'x','value':{'literal':300}}],'transitions':[{'id':'bc','event':'next','target':'c'}]},{'id':'c','entry':[{'op':'remove','id':'created'}]}]}
(root/'lifecycle').mkdir(exist_ok=True)
(root/'lifecycle'/'project.simpresentary.json').write_text(json.dumps(lifecycle,indent=2)+'\n')
# Keep labels inside their animated card group.
for card in ['tokyo','osaka','fukuoka']:
 obj=next(o for o in project['objects'] if o['id']==card);color=obj['base'].pop('color');obj['kind']='group';obj['referenceSize']={'width':240,'height':170};obj.pop('paint',None)
 project['objects'].append(shape(card+'-body',0,0,240,170,color,parentId=card,order=0,base={'radius':22,'strokeWidth':1},paint={'stroke':'#c5d0c4'}))
 for o in project['objects']:
  if o['id']==card+'-text':o['parentId']=card;o['base'].update(x=38,y=25)
  if o['id']==card+'-sub':o['parentId']=card;o['base'].update(x=38,y=83)
next(o for o in project['objects'] if o['id']=='picture').update(parentId='osaka')
next(o for o in project['objects'] if o['id']=='picture')['base'].update(x=80,y=113)
for state in project['states']:
 for action in state.get('entry',[]):
  if action.get('op')=='set-object' and action.get('id')=='osaka':action['id']='osaka-body'
(root/'project.simpresentary.json').write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n')
for path in (root/'assets').iterdir():
 if path.name not in {a['path'].split('/')[-1]for a in assets}:path.unlink()
provenance={'generator':'fontTools 4.61.1 / brotli 1.2.1','sourceFiles':{str(p):hashlib.sha256(Path(p).read_bytes()).hexdigest()for p in ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf']},'subset':'Sample corpus + ASCII + Hiragana/Katakana/Japanese punctuation; emoji U+1F600/U+1F44D. Unsupported glyphs are errors. Internal names renamed; no OS fallback is used.','assets':assets}
(root/'font-provenance.json').write_text(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n')
print([(a['id'],a['bytes']) for a in assets])
