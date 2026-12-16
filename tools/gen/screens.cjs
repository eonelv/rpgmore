// Run after trail.cjs and bag.cjs. Coordinates are in an 835 x 471 design viewport.
const fs = require('node:fs')
const {createCanvas,loadImage,Path2D} = require('@napi-rs/canvas')
const {sprites,iconSheet} = require('./trail.cjs')
const root='assets/resources/ui/', dir='docs/design/v3.1/screens/'
function part(w,h,paint) {
    const c=createCanvas(w,h),g=c.getContext('2d')
    g.imageSmoothingQuality='high'
    paint(g)
    return c
}
function clip(g,path,paint) {
    g.save();g.clip(new Path2D(path));paint();g.restore()
}
function art(name,x,y,w,h,paint) {
    const file=root+'journey/'+name+'.png'
    const c=part(w*2,h*2,g=>{g.scale(2,2);g.translate(-x,-y);paint(g)})
    fs.writeFileSync(file,c.toBuffer('image/png'))
    if(!fs.existsSync(file+'.meta')) fs.writeFileSync(file+'.meta',JSON.stringify({
        uuid:require('node:crypto').randomUUID(),importer:{textureType:2}
    },null,2)+'\n')
}
async function build() {
    fs.mkdirSync(root+'journey',{recursive:true})
    const refs={}
    for(const n of [1,10,11,12,13,15,17,18,19,22,30,32]) {
        const im=await loadImage(dir+fs.readdirSync(dir).find(f=>parseInt(f)===n))
        refs[n]=part(1670,942,g=>g.drawImage(im,0,0,1670,942))
    }
    const draw=(g,n)=>g.drawImage(refs[n],0,0,835,471)
    const patch=(g,n,x,y,w,h,X=x,Y=y,W=w,H=h)=>g.drawImage(refs[n],2*x,2*y,2*w,2*h,X,Y,W,H)
    // Preserve binding, bookmarks, stitched spine and landscape border.
    art('book',0,0,835,471,g=>{
        clip(g,'M5 418 L32 247 18 243 26 180 38 174 41 55 54 42 76 41 Q80 20 111 22 L261 22 Q277 23 288 38 Q401 42 420 64 Q436 43 540 40 L611 43 Q713 31 764 39 C776 0 835 21 809 61 L789 71 801 222 810 229 819 305 811 308 825 425 811 451 455 453 Q410 474 367 448 L365 464 347 453 329 464 331 450 20 450 Z',()=>{
            draw(g,11)
            patch(g,32,139,157,145,161,110,83,269,270)
            
            patch(g,32,139,157,145,161,457,83,279,270)
            patch(g,11,99,351,270,5,99,347,270,6)
            // Restore uninterrupted parchment behind the live bottom tabs.
            patch(g,12,451,412,306,42)
        })
    })
    art('traveler',74,76,327,303,g=>patch(g,10,74,76,327,303))
    art('valley',425,42,335,244,g=>clip(g,'M427 194 L446 146 439 114 472 66 517 58 532 68 579 52 691 52 699 68 730 82 758 130 740 142 755 254 710 284 432 284 Z',()=>draw(g,12)))
    art('postmaster',105,11,320,316,g=>clip(g,'M130 327 L108 243 117 208 157 174 147 174 155 163 198 154 189 146 176 146 171 137 150 128 156 117 144 100 158 103 156 76 179 52 160 43 163 27 181 13 206 16 218 33 212 41 233 41 258 61 269 62 270 76 264 78 272 95 280 96 282 107 278 111 285 121 282 141 277 136 267 163 288 173 298 193 320 208 360 202 381 181 391 183 387 194 413 194 423 203 419 212 397 227 380 227 363 290 311 278 324 327 Z',()=>{
        draw(g,13);patch(g,13,119,295,109,10,119,307,109,21)
    }))
    art('dialogue',4,325,827,138,g=>{
        clip(g,'M6 352 Q7 328 30 327 L804 327 Q828 327 829 355 L829 436 Q827 460 803 461 L28 461 Q5 460 5 435 Z',()=>{
            draw(g,13)
            patch(g,13,240,326,100,34,50,326,181,34)
            patch(g,13,52,391,735,14,52,359,735,43)
            patch(g,13,555,409,70,22,711,409,81,22)
        })
    })
    art('road',444,80,335,335,g=>clip(g,'M450 120 L513 91 770 84 777 372 733 411 472 389 445 342 Z',()=>draw(g,22)))
    // Broad blank margins from the empty filter page supply the paper grain.
    const blank=(g,x,y,w,h)=>patch(g,32,142,161,128,151,x,y,w,h)
    art('camp',79,134,477,203,g=>patch(g,19,79,134,477,203))
    art('satchel',0,0,835,471,g=>clip(g,'M9 397 L31 256 24 252 29 218 40 214 45 168 42 122 24 97 28 79 94 17 194 14 224 36 Q265 36 368 61 L502 53 513 47 540 48 549 55 584 52 597 38 710 38 722 47 751 50 C756 10 817 33 786 72 L798 124 789 169 795 215 805 218 810 249 801 254 822 404 789 456 430 460 426 463 408 462 405 458 68 460 32 444 Z',()=>{
        draw(g,17)
        patch(g,17,87,26,12,34,100,23,89,37)
        patch(g,17,566,79,17,28,119,73,344,42)
        patch(g,17,705,43,5,22,628,43,76,22)
        patch(g,17,94,154,113,235,94,132,645,275)
    }))
    art('guide',0,0,835,471,g=>clip(g,'M7 445 22 43 31 31 52 29 67 15 205 16 217 25 768 25 Q790 4 810 26 812 53 826 437 812 456 23 459 Z',()=>{
        draw(g,22)
        patch(g,22,109,24,11,30,119,22,79,33)
        patch(g,22,638,30,100,48,235,30,399,48)
        
        blank(g,60,81,723,340)
        blank(g,330,399,165,40)
    }))
    art("vitals",0,0,340,114,g=>{
        clip(g,"M0 1 L282 1 302 18 302 27 327 27 339 43 327 60 300 60 293 95 271 112 0 112 Z",()=>{
            patch(g,22,636,24,125,45,0,0,340,114)
            g.fillStyle="#34130d77";g.fillRect(0,0,340,114)
            patch(g,1,145,44,147,29,34,26,306,35)
            patch(g,1,266,51,12,15,34,34,258,18)
        })
    })
    art("bound",0,0,835,471,g=>clip(g,"M7 445 22 43 31 27 801 25 826 437 812 456 23 459 Z",()=>{
        draw(g,22)
        patch(g,22,638,26,110,42,42,25,751,44)
        g.save()
        g.beginPath();g.rect(29,36,776,403);g.clip()
        for(let y=36;y<439;y+=43)for(let x=29;x<805;x+=112)
            patch(g,22,649,36,96,28,x,y,112,43)
        g.fillStyle="#39110e66";g.fillRect(29,36,776,403);g.restore()
        patch(g,22,650,36,88,25,47,432,745,9)
        patch(g,22,650,30,88,33,51,438,735,9)
        patch(g,22,638,28,38,35,757,26,46,47)
    }))
    const items=await iconSheet("loot")
    const actions=await iconSheet('actions')
    const homes={campfire:[92,130],storage:[434,130],workshop:[88,226],stable:[428,226],potionRack:[88,328],house:[429,328]}
    const stats={maxHp:[141,143],maxStamina:[141,174],atk:[140,205],def:[140,237],critRate:[140,268],critDmg:[140,299],moveSpeed:[139,330],attackSpeed:[489,143],cdr:[489,174],mastery:[488,205],windDmg:[489,237],fireDmg:[488,268],iceDmg:[488,299],thunderDmg:[488,330]}
    const abilities={wind:[154,127],fire:[225,127],swim:[293,205],ice:[220,205],climb:[292,128],spiritSight:[249,355],glide:[363,282],thunder:[362,205],heatResist:[362,129],breakRock:[143,281],poisonResist:[147,205],coldResist:[290,281],seafaring:[220,281]}
    const hud={portrait:[69,65,41],hud_bag:[537,39,21],hud_person:[593,39,21],hud_map:[649,39,21],hud_potion:[52,398,20],hud_horse:[108,398,21],hud_wind:[164,398,21],hud_scatter:[581,397,20],hud_fire:[630,397,20],hud_lock:[677,397,20],hud_speed:[723,397,20],hud_bow:[780,390,32]}
    const skill={scatter:0,pierce:1,tripwire:2,homing:5,arrowRain:0,quake:6,shadow:3,elemBurst:6,barrage:0,windWalk:3,eagleEye:7,backleap:1}
    function sprite(name,w,h) {
        if (/^icon_mat_(eagleFeather|thunderFeather|mistShroom|glowcap|moonScale)$/.test(name))return part(w,h,g=>{
            g.scale(w/64,h/64)
            const blue=name.includes("thunder")||name.includes("glow")||name.includes("moon")
            const grad=g.createLinearGradient(12,3,40,56)
            grad.addColorStop(0,blue?"#d8ffff":"#fff4bf")
            grad.addColorStop(.5,blue?"#42c3eb":"#e09545")
            grad.addColorStop(1,blue?"#542199":"#832c19")
            const shape=(path,color)=>{
                const outline=new Path2D(path)
                g.fillStyle=color;g.strokeStyle="#562912";g.lineWidth=1.5;g.stroke(outline);g.fill(outline)
            }
            if(name.endsWith("Feather")){
                shape("M11 53 Q9 14 57 4 L54 21 43 26 52 25 46 36 32 39 40 41 Q28 52 11 53 Z",grad)
                shape("M6 60 L15 46 48 13 23 43 Z","#ffedb2")
            }else if(name.endsWith("Scale")){
                shape("M32 3 L59 32 Q33 86 5 32 Z",grad)
                shape("M12 31 Q32 64 52 31 Q32 50 12 31","#efa849")
            }else{
                shape("M28 26 Q27 44 18 53 Q36 66 45 53 L36 26 Z","#ffdc99")
                shape("M4 31 Q30 -20 60 31 Q37 44 4 31 Z",grad)
                for(const [x,y] of [[24,17],[44,24],[16,27]]){
                    g.beginPath();g.arc(x,y,3,0,7);g.fillStyle="#ffefca";g.fill()
                }
            }
        })
        const home=homes[name.slice(10)]
        if(home)return part(w,h,g=>patch(g,18,...home,138,86,0,h*.18,w,h*.64))
        // Related resources share silhouettes. Vary pigment by species and region.
        const mat={icon_mat_crucian:10,icon_mat_boarBristle:9,icon_mat_mapleHeart:6,
            icon_mat_ancientWood:6,icon_mat_blindFish:10,icon_mat_frogSkin:9,icon_mat_glowDew:12,
            icon_mat_glowGrass:7,icon_mat_glowTrout:10,icon_mat_iceFish:10,icon_mat_iron:8,
            icon_mat_lakeCarp:10,icon_mat_mistWolfFur:9,icon_mat_peachWood:6,icon_mat_pine:6,
            icon_mat_reedRoot:7,icon_mat_silver:8,icon_mat_silverfish:10,icon_mat_snowLotus:11,
            icon_mat_snowWolfHide:9,icon_mat_thunderCrystal:8,icon_mat_willow:6,
            icon_potion_heal:12,icon_potion_spirit:12,icon_potion_fireDmg:12}
        const meal={icon_food_grilledFish:15,icon_food_boarMeat:14,icon_food_mapleCake:13,icon_mat_pollen:12}
        if(name in meal)return part(w,h,g=>{
            const i=meal[name],s=actions.width/4
            g.drawImage(actions,(i%4)*s,Math.floor(i/4)*s,s,s,0,0,w,h)
        })
        if(name==="icon_food_herbSoup")return part(w,h,g=>patch(g,19,629,350,42,41,0,0,w,h))
        const equipment=/^icon_(armor|bow|trinket)_(\d+)$/.exec(name)
        if(equipment&&+equipment[2]>2)return part(w,h,g=>{
            const k=+equipment[2],i={armor:k%2?1:5,bow:k%2?0:4,trinket:k%2?3:2}[equipment[1]],s=items.width/4
            g.filter="hue-rotate("+(k*47)+"deg)"
            g.drawImage(items,(i%4)*s,Math.floor(i/4)*s,s,s,0,0,w,h)
        })
        const talent=/^icon_talent_(archery|element|ranger)_(\d)_([abc])$/.exec(name)
        if(talent){
            const [,tree,tier,col]=talent
            const pool={archery:["scatter","pierce","homing","arrowRain","barrage"],element:["elemBurst","windWalk","quake","shadow","homing"],ranger:["windWalk","eagleEye","tripwire","backleap","shadow"]}
            return sprite("icon_rune_"+pool[tree][+tier-1]+"_"+col,w,h)
        }
        if(name in mat)return part(w,h,g=>{
            const i=mat[name],s=items.width/4
            const filters={iron:"grayscale(1) brightness(.7)",silver:"grayscale(1) brightness(1.6)",
                snowWolfHide:"grayscale(1) brightness(1.5)",snowLotus:"grayscale(.85) brightness(1.6)",
                silverfish:"grayscale(1) brightness(1.3)",boarBristle:"brightness(.55)",pine:"brightness(.8)",
                thunderCrystal:"hue-rotate(243deg)",heal:"none",fireDmg:"hue-rotate(30deg)",spirit:"hue-rotate(190deg)"}
            g.filter=filters[name.split("_")[2]]||"hue-rotate("+(Object.keys(mat).indexOf(name)*39+24)+"deg)"
            g.drawImage(items,(i%4)*s,Math.floor(i/4)*s,s,s,0,0,w,h)
        })
        const stat=stats[name.slice(3)],ability=abilities[name.replace(/^ab_|_off$/g,'')]
        const match=/^icon_(skill|rune)_(\w+?)(?:_([abc]))?$/.exec(name)
        const button={btn_normal:229,btn_jade:229,btn_pressed:229,btn_jade_down:229,btn_warm:403,btn_gray:577,btn_disabled:577,chip_on:229,chip_off:403,tab_selected:229,tab_normal:403,dlg_namebar:229,title_plaque:403,dlg_choice_hover:229,dlg_choice_bg:403,dlg_choice_bye:403}[name]
        const q=['white','green','blue','purple','orange'].indexOf(name.slice(6))
        if(!button&&!hud[name]&&!stat&&!ability&&!match&&q<0&&!['slot_bg','btn_close','hud_ice','hud_thunder'].includes(name))return
        return part(w,h,g=>{
            g.scale(w/100,h/100)
            const circle=(n,x,y,r)=>{g.beginPath();g.arc(50,50,50,0,Math.PI*2);g.clip();patch(g,n,x-r,y-r,2*r,2*r,0,0,100,100)}
            if(button){
                if(/pressed|down/.test(name))g.filter='brightness(0.73)'
                clip(g,'M1 32 11 3 89 3 99 31 99 68 89 97 11 97 1 69 Z',()=>{
                    patch(g,30,button,89,156,51,0,0,100,100)
                    patch(g,30,button+18,96,6,32,12,14,76,63)
                })
            }else if(name==='btn_close')circle(10,789,43,27)
            else if(hud[name])circle(1,...hud[name])
            else if(stat||name==='hud_ice'||name==='hud_thunder'){
                const [x,y]=stat||stats[name.slice(4)+'Dmg']
                patch(g,11,x-16,y-14,32,28,0,0,100,100)
                const data=g.getImageData(0,0,w,h)
                for(let i=0;i<data.data.length;i+=4){
                    const [r,b,c]=data.data.subarray(i,i+3)
                    if(r>219&&b>159&&c>100&&r>b&&b>c)data.data[i+3]=0
                }
                g.putImageData(data,0,0)
            }else if(ability){
                if(name.endsWith('_off'))g.filter='grayscale(1) brightness(.8)'
                else if(!['ab_wind','ab_fire'].includes(name))g.filter='sepia(.95) saturate(4) hue-rotate(130deg)'
                circle(12,...ability,28)
            }else if(match){
                const [,kind,id,variant]=match,i=skill[id],s=actions.width/4
                if(i==null)throw Error(name)
                const angle=Object.keys(skill).indexOf(id)*31
                g.filter='hue-rotate('+angle+'deg)'
                circle(12,154,127,31)
                g.filter='none'
                g.drawImage(actions,(i%4)*s,Math.floor(i/4)*s,s,s,8,8,84,84)
                if(kind==='rune'){
                    g.fillStyle={a:'#8f291b',b:'#056761',c:'#532781'}[variant]
                    g.strokeStyle='#ffdf89';g.lineWidth=3;g.beginPath();g.arc(73,73,21,0,7);g.fill();g.stroke()
                    g.font='bold 29px Arial';g.fillStyle='#fff1c6';g.fillText(variant.toUpperCase(),62,83)
                }
            }else{
                const d=w===84?8:0
                const x=q<0?230:[229,335,441,548,655][q]
                clip(g,'M0 14 14 0 86 0 100 14 100 86 86 100 14 100 0 86 Z',()=>{
                    patch(g,30,x,q<0?258:160,81,80,d,d,100-2*d,100-2*d)
                    if(q>=0)g.clearRect(d+7,d+7,86-2*d,86-2*d)
                })
            }
        })
    }
    art("backleap",0,0,48,48,g=>g.drawImage(sprite("icon_skill_backleap",96,96),0,0,48,48))
    for(const pkg of ['Common','MainHud','Character','Dialog','Skill']){
        const file=root+pkg+'_atlas0.png',im=await loadImage(file)
        const atlas=part(im.width,im.height,g=>g.drawImage(im,0,0)),g=atlas.getContext('2d')
        for(const {name,atlas:id,x,y,w,h,dx,dy,rotated} of sprites(pkg)){
            const c=sprite(name,w,h)
            if(!c)continue
            const source='FGUIProject/assets/'+pkg+'/img/'+name+'.png'
            const orig=await loadImage(source)
            if(rotated||dx||dy||id!=='atlas0'||orig.width!==w||orig.height!==h)throw Error(source)
            fs.writeFileSync(source,c.toBuffer('image/png'))
            g.clearRect(x,y,w,h);g.drawImage(c,x,y)
        }
        fs.writeFileSync(file,atlas.toBuffer('image/png'))
    }
    for(const folder of ['assets/gen/ui/',...'home skill rune mat equip consumable talent'.split(' ').map(id=>'assets/gen/icons/'+id+'/')]){
        for(const file of fs.readdirSync(folder).filter(n=>n.endsWith('.png'))){
            const im=await loadImage(folder+file),c=sprite(file.slice(0,-4),im.width,im.height)
            if(c)fs.writeFileSync(folder+file,c.toBuffer('image/png'))
        }
    }
    for (const group of ['mat','equip']) {
        const base='assets/gen/icons/'
        const {image,size,frames}=JSON.parse(fs.readFileSync(base+'icons_'+group+'.json','utf8'))
        const sheet=createCanvas(size.w,size.h),g=sheet.getContext('2d')
        for (const [key,{x,y,w,h}] of Object.entries(frames)) {
            const icon=await loadImage(base+group+'/'+key+'.png')
            if(icon.width!==w||icon.height!==h)throw Error('Icon size mismatch: '+key)
            g.drawImage(icon,x,y)
        }
        fs.writeFileSync(base+image,sheet.toBuffer('image/png'))
    }
}
build().catch(e=>{console.error(e);process.exitCode=1})
