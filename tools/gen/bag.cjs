// Run at the repository root with @napi-rs/canvas@1.2.1 installed under tools.
// Sprite coordinates use the original 3.1 design resolution. Never bake inventory
// entries, currency, selected state or the scene into the leather cutout.
const { createCanvas, loadImage, Path2D } = require('@napi-rs/canvas')
const fs = require('node:fs')
const dir = 'assets/resources/ui/bag/'
fs.mkdirSync(dir,{recursive:true})
function exportPart(id,w,h,draw) {
    const c=createCanvas(w,h), g=c.getContext('2d')
    draw(g)
    const file=dir+id+'.png'
    fs.writeFileSync(file,c.toBuffer('image/png'))
    if (!fs.existsSync(file+'.meta')) fs.writeFileSync(file+'.meta', JSON.stringify({
        uuid:require('node:crypto').randomUUID(), importer:{textureType:2}
    },null,2)+'\n')
}
function cut(g,path,draw) {
    g.save()
    g.clip(new Path2D(path))
    draw()
    g.restore()
}
function well(g,x,y,w,h) {
    const shade=g.createLinearGradient(x,y,x,y+h)
    shade.addColorStop(0,'#210e0d')
    shade.addColorStop(.08,'#411d16')
    shade.addColorStop(.88,'#351713')
    shade.addColorStop(1,'#24100f')
    g.beginPath();g.roundRect(x,y,w,h,36)
    g.fillStyle=shade;g.fill()
    g.lineWidth=3;g.strokeStyle='#29100c';g.stroke()
}
async function build() {
    const screen=n=>loadImage('docs/design/v3.1/screens/'+n+'.png')
    const [wide,tall,empty,mats]=await Promise.all(['06-背包装备','09-竖屏背包','32-筛选为空','08-素材'].map(screen))
    exportPart('wide',1670,941,g=>{
        cut(g,'M46 182 L66 138 163 51 Q190 29 242 30 L393 27 420 48 445 55 454 71 Q531 66 661 104 Q813 142 1003 108 Q1017 85 1076 96 L1091 110 1167 100 1189 75 1416 75 1438 94 1503 101 C1514 40 1607 47 1589 120 L1574 138 1590 201 Q1610 264 1583 323 L1598 430 Q1633 455 1609 502 L1633 774 Q1661 789 1632 841 L1584 902 Q1566 932 1421 917 L876 917 871 924 818 924 815 917 243 917 Q104 940 73 899 L27 833 Q4 795 35 773 L59 508 Q30 490 61 436 L79 430 91 351 Q49 318 86 243 Q49 220 46 182 Z',()=>{
            g.drawImage(wide,0,0)
            g.drawImage(wide,1404,85,16,46,1257,85,153,46)
            well(g,139,251,1371,580)
            // Underlay for the deckled paper sprite, including the bow tip.
            g.drawImage(empty,958,165,568,677,958,165,568,677)
            g.drawImage(empty,1220,278,206,530,958,278,267,530)
            g.fillStyle='#301411'
            g.fillRect(953,240,56,600)
            // Continue the recessed tray beneath the left deckle edge.
            g.drawImage(wide,350,806,31,20,950,824,50,20)
        })
    })
    exportPart('tall',941,1672,g=>{
        cut(g,'M11 204 Q45 123 89 83 L137 61 327 58 356 80 383 90 391 102 444 105 456 118 497 126 516 108 752 108 776 133 807 136 C815 70 913 84 895 161 Q942 210 906 271 Q938 341 913 420 L925 583 Q938 622 919 675 L936 1506 Q941 1541 883 1625 Q855 1667 761 1651 L499 1651 497 1661 440 1661 438 1652 155 1652 Q52 1672 27 1583 L5 1521 17 1442 23 674 Q4 645 15 590 L28 581 31 411 Q-1 353 39 263 Q9 246 11 204 Z',()=>{
            g.drawImage(tall,0,0)
            g.drawImage(tall,741,118,13,46,585,118,154,46)
            well(g,88,296,783,726)
            well(g,61,1044,817,506)
        })
    })
    // The broad margins in the empty-state art supply clean matching paper.
    exportPart('paper',562,624,g=>{
        cut(g,'M4 57 L20 11 74 0 131 8 245 1 338 6 478 0 536 10 555 43 548 119 561 185 550 238 561 318 555 431 562 514 545 596 514 615 471 622 419 612 352 618 298 611 205 624 140 615 80 622 9 614 0 578 6 482 1 400 8 350 1 235 8 160 Z',()=>{
            g.drawImage(empty,130,236,301,603,0,0,301,624)
            g.drawImage(empty,1267,234,263,606,299,0,263,624)
        })
    })
    exportPart('empty',420,269,g=>{
        const mask=g.createRadialGradient(210,135,93,210,135,211)
        mask.addColorStop(0,'#fff');mask.addColorStop(.86,'#fff');mask.addColorStop(1,'#ffffff00')
        g.drawImage(empty,618,375,420,269,0,0,420,269)
        g.globalCompositeOperation='destination-in';g.fillStyle=mask;g.fillRect(0,0,420,269)
        const edge=g.createLinearGradient(0,0,0,269)
        for(const [p,v] of [[0,0],[.04,1],[.96,1],[1,0]])edge.addColorStop(p,'rgba(255,255,255,'+v+')')
        g.fillStyle=edge;g.fillRect(0,0,420,269)
    })
    exportPart('slot',112,112,g=>g.drawImage(tall,378,893,143,112,0,0,112,112))
    exportPart('action',376,122,g=>{
        cut(g,'M7 55 L58 8 319 8 367 55 367 73 318 111 54 111 6 72 Z',()=>{
            g.drawImage(wide,-1072,-687)
            g.drawImage(wide,1156,711,36,72,118,24,147,72)
        })
    })
    // Keep the turquoise feathers outside the paper edge. The violet wash is
    // separate from the silhouette so the bow can also be used in a small cell.
    exportPart('longwind',520,350,g=>{
        g.save(); g.translate(266,177);g.rotate(-.48);g.scale(1,.49)
        const glow=g.createRadialGradient(0,0,12,0,0,275)
        glow.addColorStop(0,'#b46ceecc');glow.addColorStop(.61,'#b56af47d');glow.addColorStop(1,'#a057f000')
        g.fillStyle=glow;g.fillRect(-280,-280,560,560);g.restore()
        const bow='M53 343 L102 281 58 281 111 254 Q152 215 183 213 Q148 258 222 235 L228 229 234 233 260 217 266 181 295 196 309 185 310 171 Q331 182 350 148 L358 145 Q384 88 350 98 L345 102 343 98 327 111 325 120 318 121 311 128 315 116 308 115 314 98 321 100 Q357 64 410 44 L413 46 Q435 32 455 12 Q447 48 433 63 Q458 56 491 48 Q465 84 427 95 L479 97 Q457 122 425 122 L454 139 410 146 427 162 391 158 399 171 371 164 367 171 374 176 351 207 Q342 190 331 197 L326 201 320 199 304 210 303 245 Q284 231 269 234 L265 229 242 244 243 253 237 256 238 262 216 265 195 306 191 282 155 325 166 289 111 334 129 295 Z'
        g.strokeStyle='#ad5b18';g.lineWidth=2.5;g.beginPath();g.moveTo(167,239);g.lineTo(317,121);g.stroke()
        g.strokeStyle='#ffe9ac';g.lineWidth=1;g.stroke()
        cut(g,bow,()=>g.drawImage(wide,-1000,-160))
    })
    const {iconSheet,loot,actions} = require('./trail.cjs')
    for(const [sheet,table] of [['loot',loot],['actions',actions]]) {
        const atlas=await iconSheet(sheet), size=atlas.width/4
        for(const [name,i] of Object.entries(table)) {
            if(!name.startsWith('icon_') || name==='icon_bow_02') continue
            exportPart(name,300,300,g=>g.drawImage(atlas,(i%4)*size,Math.floor(i/4)*size,size,size,0,0,300,300))
        }
    }
    exportPart('filters',754,164,g=>{
        g.fillStyle='#391914';g.strokeStyle='#da9450';g.lineWidth=4
        g.beginPath();g.roundRect(3,3,748,158,18);g.fill();g.stroke()
        g.strokeStyle='#b7784c';g.lineWidth=2;g.setLineDash([6,5])
        g.beginPath();g.roundRect(10,10,734,144,12);g.stroke()
    })
    for(const [name,src] of [['equip',wide],['mat',mats]]) exportPart(name,531,98,g=>{
        cut(g,'M2 30 L25 6 247 6 270 29 270 67 248 89 25 89 2 68 Z M276 30 L300 6 499 6 523 29 523 68 499 89 300 89 276 67 Z',()=>g.drawImage(src,-241,-146))
    })
}
build().catch(e=>{console.error(e);process.exitCode=1})
