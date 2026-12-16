// From repo root: npm install --prefix tools --no-save --package-lock=false @napi-rs/canvas@1.2.1
// node tools/gen/trail.cjs (after exporting the FairyGUI packages)
const fs = require('node:fs')
const { createCanvas, loadImage } = require('@napi-rs/canvas')

// Read the existing FairyGUI v7 export. Keep the editor's IDs, trimming and packing.
function sprites(pkg) {
    const b = fs.readFileSync('assets/resources/ui/' + pkg + '.fui')
    let i = 9
    function short() { i += 2; return b.readUInt16BE(i - 2) }
    function int() { i += 4; return b.readInt32BE(i - 4) }
    function str() { const n = short(); i += n; return b.toString('utf8', i - n, i) }
    str(); str()
    const base = i + 20
    if (b[8] || !b[base+1] || b.readInt32BE(4) !== 7) throw Error('Unsupported package')
    function section(n) { i = base + b.readUInt16BE(base + 2 + n*2) }
    section(4)
    const strings = Array.from({length:int()}, str)
    section(1)
    const names = new Map()
    for (let n = short(); n; n--) {
        const len = int(), end = i + len
        if (b[i++] === 0) names.set(strings[short()], strings[short()])
        i = end
    }
    section(2)
    const list = []
    for (let n = short(); n; n--) {
        const len = short(), end = i + len
        const name = names.get(strings[short()]), atlas = strings[short()]
        const x=int(), y=int(), w=int(), h=int(), rotated=b[i++], trimmed=b[i++]
        const dx=trimmed?int():0, dy=trimmed?int():0
        if (name) list.push({name,atlas,x,y,w,h,rotated,dx,dy})
        i = end
    }
    return list
}

// Render at the source resolution, keeping the existing nine-slice margins.
const brass = ['#fff4ba','#eeae57','#a65320','#ffd877']
const leather = ['#b75c35','#833b22','#542419']
const jade = ['#47c6ad','#08766f','#064342']
const paper = ['#ffd594','#ffebc8','#ffdfaa','#efb872']
const ink = '#371711'
const gray = ['#a29887','#716a63','#423933']
const quality = {white:'#fff1d5',green:'#77eb76',blue:'#54baff',purple:'#d784ff',orange:'#ff9d30'}

// Existing 4 × 4 design atlases, indexed by the actual exported resource names.
const loot = {
    icon_bow_02:0, icon_armor_02:1, icon_trinket_02:2, icon_trinket_01:3,
    icon_bow_01:4, icon_armor_01:5, icon_mat_oak:6, icon_mat_plantain:7,
    icon_mat_copper:8, icon_mat_wolfHide:9, icon_mat_creekFish:10, icon_mat_windbell:11,
    hud_bow:0, hud_oak:6, hud_potion:12, hud_bag:13, hud_map:14, hud_gold:15, ico_gold:15,
}
const actions = {
    hud_scatter:0, hud_leap:1, hud_lock:2, hud_speed:3, hud_horse:4, hud_wind:5, hud_fire:6,
    hud_quest:7, hud_house:9, icon_mat_daisy:12, icon_mat_maple:13, ab_wind:5, ab_fire:6,
}
async function iconSheet(key) {
    const img=await loadImage('docs/design/v2/src/'+key+'.png')
    const sheet=createCanvas(img.width,img.height), ctx=sheet.getContext('2d')
    ctx.drawImage(img,0,0)
    const data=ctx.getImageData(0,0,img.width,img.height)
    const p=data.data
    // Convert the atlas white matte to alpha before downsampling.
    for(let i=0;i<p.length;i+=4) {
        const min=Math.min(p[i],p[i+1],p[i+2])
        p[i+3]=Math.max(0,Math.min(255,(246-min)*6))
    }
    ctx.putImageData(data,0,0)
    return sheet
}

function skin(name,w,h,{hero,items,skills}) {
    const c=createCanvas(w,h), g=c.getContext('2d')
    function paint(colors) {
        if (typeof colors === 'string') return colors
        const gr=g.createLinearGradient(0,0,0,h)
        colors.forEach((v,i)=>gr.addColorStop(i/(colors.length-1),v))
        return gr
    }
    function box(d,r,color,stroke=0,bottom=0) {
        g.beginPath()
        g.roundRect(d,d,w-2*d,h-2*d-bottom,Math.max(0,r))
        if (stroke) { g.strokeStyle=paint(color); g.lineWidth=stroke; g.stroke() }
        else { g.fillStyle=paint(color); g.fill() }
    }
    function disc(r,color,line=0,x=w/2,y=h/2) {
        g.beginPath(); g.arc(x,y,r,0,Math.PI*2)
        if(line) {g.lineWidth=line;g.strokeStyle=paint(color);g.stroke()}
        else {g.fillStyle=paint(color);g.fill()}
    }
    function path(points,color,line=0) {
        g.beginPath()
        for(let i=0;i<points.length;i+=2) g.lineTo(points[i],points[i+1])
        if(line){g.lineWidth=line;g.strokeStyle=color;g.stroke()}
        else {g.fillStyle=color;g.fill()}
    }
    function stitch(d,r) {
        g.setLineDash([4,3]);box(d,r,'#f6c07c99',1);g.setLineDash([])
    }
    function bolt(x,y,r=3) {
        disc(r+1,ink,0,x,y);disc(r,'#c47a33',0,x,y);disc(r*.53,'#fff0a7',0,x-.6,y-.9)
    }
    function corners(fn) {
        for(const x of [1,-1]) for(const y of [1,-1]) {
            g.save();g.translate(x<0?w:0,y<0?h:0);g.scale(x,y);fn();g.restore()
        }
    }
    function sheet(d) {
        box(d,7,'#8b461f');box(d+1,6,paper);box(d+4,4,'#be702c88',1)
        if (name==='detail_bg') {
            path([w-7,1,w-1,7,w-7,7],'#cf8c47')
            return
        }
        path([w-d-13,d+1,w-d-1,d+13,w-d-13,d+13],'#d48b42')
        path([w-d-13,d+1,w-d-1,d+13,w-d-12,d+11],'#fff3ce')
    }
    function button(colors,down=false) {
        const r=Math.min(12,h/3)
        if(down) g.translate(0,2)
        box(0,r,ink,0,down?2:0);box(1,r-1,brass,0,3);box(3,r-3,ink,0,3)
        box(4,r-4,colors,0,3);box(5,r-5,'#fff4b944',1,3)
        if (h>=36 && w>80) for (const x of [9,w-9]) {
            const y=h/2-1
            path([x,y-4,x+3,y,x,y+4,x-3,y],'#ffdb8e')
        }
    }
    if (name in loot || name in actions) {
        const a=name in loot?items:skills, index=loot[name]??actions[name], size=a.width/4
        g.imageSmoothingQuality='high'
        g.drawImage(a,index%4*size,Math.floor(index/4)*size,size,size,0,0,w,h)
    } else if (/^panel_/.test(name)) {
        const d=name==='panel_bg'?8:0
        box(d,14,ink);box(d+2,12,brass,0,1);box(d+3,11,leather,0,2)
        stitch(d+6,8);box(d+9,6,'#431f16');box(d+10,5,['#783b24','#54291d','#40251f'])
        corners(()=>bolt(d+6,d+6,2))
    } else if(name==='corner') {
        path([1,27,1,11,11,1,27,1,19,7,8,8,7,19],ink)
        path([2,25,2,11,11,2,25,2,17,6,7,7,6,17],paint(brass));bolt(10,10)
    } else if (['detail_bg','stage_bg','dlg_panel'].includes(name)) {
        if(name==='dlg_panel'){box(0,18,ink);box(2,16,leather);stitch(5,12);sheet(8)}
        else sheet(0)
    } else if(name==='hero') {
        g.drawImage(hero,0,78,200,300)
    } else if(name==='dlg_portrait_bg') {
        disc(w/2,ink)
    } else if(name==='portrait') {
        disc(47,ink);disc(45,brass);disc(41,ink);disc(39,jade);g.clip()
        g.drawImage(hero,-29,-4,131,197)
    } else if(name==='btn_close') {
        disc(23,ink);disc(21,brass);disc(18,leather)
        g.lineCap='round'
        for(const a of [-1,1]) path([16,24-8*a,32,24+8*a],'#fff2c4',3.5)
    } else if (/^(btn_|tab_(normal|selected)|chip_|title_|dlg_choice_|dlg_namebar|place_plaque)/.test(name)) {
        const on=/jade|normal$|pressed|selected|_on$|hover|namebar/.test(name) && name!=='tab_normal'
        button(on?jade:/gray|disabled/.test(name)?gray:leather,/down|pressed/.test(name))
        if(name==='tab_selected')path([w/2-6,h-6,w/2+6,h-6,w/2,h],'#ffdf80')
    } else if(name==='slot_bg') {
        box(0,10,ink);box(1,9,['#9f582c','#c68846']);box(2,8,['#291410','#54291d','#713521'])
        box(5,6,'#ffcd7940',1)
        const x=w/2,y=h/2
        path([x-9,y,x,y-10,x+9,y,x,y+10,x-9,y],'#ffce8a24',2)
    } else if (name.startsWith('frame_')) {
        const q=quality[name.slice(6)]
        box(3,8,ink,5);box(3,8,q,3);box(6,5,q+'77',1)
        corners(()=>path([3,15,3,8,8,3,15,3,8,7],'#fff8d1'))
    } else if (/^slot_(sel|hover)/.test(name)) {
        g.shadowColor='#ff9d00';g.shadowBlur=7;box(3,8,'#ffce4b',3)
        if(name==='slot_sel') corners(()=>path([1,22,1,6,6,1,22,1,8,8],'#ffffc1'))
    } else if (/^(mm_ring|ring_|ability_|skill_|round_btn|elem_|dlg_portrait_ring)/.test(name)) {
        const r=w/2-2, off=/lock|off|silver/.test(name), ring=/ring|frame/.test(name)
        const k=w>100?1.6:w<50?.65:1
        disc(r-3*k,ink,7*k)
        disc(r-3*k,off?gray:brass,4*k)
        if(!ring || /^ring_(gold|silver|lock)$/.test(name)) disc(r-6*k,/lock|off/.test(name)?gray:/gold|big|ability_on|elem_on/.test(name)?jade:leather)
        disc(r-7*k,'#ffdd9499',1)
        if(name==='mm_ring')for(const a of [0,Math.PI/2,Math.PI,Math.PI*1.5])
            bolt(w/2+Math.cos(a)*(r-5),h/2+Math.sin(a)*(r-5),4)
    } else if (/^(thin_|bar_)/.test(name)) {
        box(0,Math.min(h/2,6),/bg/.test(name)?ink:/spirit/.test(name)?['#93fff4','#13c7b9','#036a66']:/exp|ult|lag|tame/.test(name)?brass:['#ff9e74','#ed4230','#9b1414'])
        if(h>=10) box(1,5,/bg/.test(name)?'#ce8848':'#fff2c16b',1)
    } else if (/^(tooltip_bg|stat_bg|tag_bg|dlg_portrait_bg)/.test(name)) {
        box(0,6,brass);box(1,5,['#713b25','#40251f'])
    } else if (/^fade_/.test(name)) {
        const f=g.createLinearGradient(0,0,w,0)
        f.addColorStop(0,name==='fade_jade'?'#075952ee':'#482014ee');f.addColorStop(1,'#481d1300')
        g.fillStyle=f;g.fillRect(0,0,w,h)
    } else if(/_line$|dlg_vline/.test(name)) box(0,0,'#d68c48')
    else if(name==='stage_ring') {
        g.fillStyle='#75290944';g.beginPath();g.ellipse(120,35,85,16,0,0,Math.PI*2);g.fill()
    }
    else if(name==='key_cap'){box(0,4,ink);box(1,3,paper,0,2)}
    else return null
    if (w===84 && /^(frame_|slot_)/.test(name)) {
        const inset=createCanvas(w,h)
        inset.getContext('2d').drawImage(c,7,7,70,70)
        return inset
    }
    return c
}

// NPCs ship with text placeholders. Keep portrait URLs and use job emblems
// until individual portraits are supplied. Do not rewrite finished portraits.
async function jobBadges(art) {
    const badges = {
        postmaster:['skills',7], smith:['skills',10], grocerShili:['items',13],
        herbalist:['items',7], rancher:['skills',4], hunter:['items',4],
        bowyer:['items',0], mapleElder:['skills',13], grocerFenglin:['skills',11],
        ranger:['skills',0],
    }
    for (const [name,[key,index]] of Object.entries(badges)) {
        const file='assets/gen/portraits/npc_'+name+'.png'
        const old=await loadImage(file)
        const c=createCanvas(old.width,old.height), g=c.getContext('2d')
        g.drawImage(old,0,0)
        const [red,green,blue]=g.getImageData(4,4,1,1).data
        if(red<200 || blue<100 || green>110) continue
        g.clearRect(0,0,c.width,c.height)
        g.scale(c.width/128,c.height/128)
        const bg=g.createLinearGradient(0,0,0,128)
        bg.addColorStop(0,'#38a693');bg.addColorStop(1,'#073d3a')
        g.beginPath();g.arc(64,64,64,0,Math.PI*2);g.fillStyle=bg;g.fill()
        g.beginPath();g.arc(64,64,56,0,Math.PI*2)
        g.strokeStyle='#ffdf93';g.setLineDash([4,4]);g.stroke()
        const a=art[key], size=a.width/4
        g.drawImage(a,index%4*size,Math.floor(index/4)*size,size,size,18,18,92,92)
        fs.writeFileSync(file,c.toBuffer('image/png'))
    }
}

async function main() {
    const art={
        hero:await loadImage('docs/design/v2/src/hero.png'),
        items:await iconSheet('loot'),
        skills:await iconSheet('actions'),
    }
    for (const pkg of ['Common','MainHud','Character','Dialog']) {
        const file='assets/resources/ui/'+pkg+'_atlas0.png'
        const old=await loadImage(file)
        const atlas=createCanvas(old.width,old.height), ctx=atlas.getContext('2d')
        ctx.drawImage(old,0,0)
        let count=0
        for (const {name,atlas:id,x,y,w,h,rotated,dx,dy} of sprites(pkg)) {
            const sprite=skin(name,w,h,art)
            if(!sprite) continue
            const source='FGUIProject/assets/'+pkg+'/img/'+name+'.png'
            const original=await loadImage(source)
            if(rotated || dx || dy || original.width!==w || original.height!==h || id!=='atlas0')
                throw Error('Re-export using FairyGUI editor: '+source+' '+id)
            const bytes=sprite.toBuffer('image/png')
            fs.writeFileSync(source,bytes)
            if (name.startsWith('icon_')) {
                const folder=name.startsWith('icon_mat_')?'mat':'equip'
                const native='assets/gen/icons/'+folder+'/'+name+'.png'
                const {width,height}=await loadImage(native)
                fs.writeFileSync(native,skin(name,width,height,art).toBuffer('image/png'))
            }
            ctx.clearRect(x,y,w,h)
            ctx.drawImage(sprite,x,y)
            count++
        }
        fs.writeFileSync(file,atlas.toBuffer('image/png'))
        console.log(pkg,count)
    }
    await jobBadges(art)
    const dir='assets/gen/ui/'
    for (const file of fs.readdirSync(dir).filter(n=>n.endsWith('.png'))) {
        const {width,height}=await loadImage(dir+file)
        const sprite=skin(file.slice(0,-4),width,height,art)
        if(sprite) fs.writeFileSync(dir+file,sprite.toBuffer('image/png'))
    }
}
module.exports = { sprites, iconSheet, loot, actions }
if (require.main === module) main().catch(e=>{console.error(e);process.exitCode=1})
