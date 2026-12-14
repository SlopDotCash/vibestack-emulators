import type { Site, Item } from "./catalog.ts"

const circle = (x: number,y: number,r: number,fill: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const oval = (x: number,y: number,rx: number,ry: number,fill: string) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`
const path = (fill: string,d: string) => `<path fill="${fill}" d="${d}"/>`
const stroke = (color: string,w: number,d: string) => `<path fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`
const rect = (x: number,y: number,w: number,h: number,r: number,fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const group = (transform: string, svg: string) => `<g transform="${transform}">${svg}</g>`
const sequence = (count:number,f:(i:number)=>string) => Array.from({length:count},(_,i) => f(i)).join("")
const frame = (first:string,second:string,layer:string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300" width="480" height="300">
  <defs><linearGradient id="bg" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${first}"/><stop offset="1" stop-color="${second}"/></linearGradient></defs>
  <rect width="480" height="300" fill="url(#bg)"/>${layer}</svg>`
const studio = (bg:string,svg:string) => frame("#fffcf6",bg,oval(240,242,116,12,"#30302020") + svg)
const stars = sequence(90,i => circle((173*i+7)%480,(37*i*i+73*i+19)%300,1+i%5*.22,"#ffffff98"))
const apple = path("#b83637","M236 103 C179 68 139 113 162 172 Q188 250 233 231 C264 245 311 229 317 152 Q324 76 249 100Z")
  + path("#e14e37","M235 105 C164 69 142 163 205 209 Q226 224 251 202 Q284 173 274 124 Q267 89 235 105")
  + stroke("#ffb288",9,"M185 147 Q185 122 200 117")
  + stroke("#633d1d",8,"M240 106 Q242 82 227 65")
  + path("#347d46","M240 91 Q246 49 302 61 Q286 98 240 91")
const bike = [122,358].map(x => circle(x,184,64,"#243e45") + circle(x,184,55,"#f7f5e6")
  + sequence(10,i => group(`rotate(${18*i} ${x} 184)`,stroke("#b2c4c1",1.3,`M${x} 129v110`)))).join("")
  + stroke("#12655f",9,"M122 184 L202 103 L239 184 H122 L197 113 L317 94 L239 184 M302 68 L358 184")
  + stroke("#222c2d",8,"M202 103 L193 80 M168 76 L214 76 M304 68 L317 54 H350 V63")
  + circle(239,184,16,"#273f43") + stroke("#d66a29",5,"M239 184 L253 205 H264")
const flowers = sequence(17,i => {
  const x = (137*i)%420 + 31
  const y = 69 + (i*47)%172
  return stroke("#477653",4,`M${x} ${y}q-12 81 5 250`)
    + group(`translate(${x} ${y}) scale(${.66+(i%5)*.12})`,sequence(7,j => group(`rotate(${j*360/7})`,oval(0,-20,10,20,["#ffacd4","#f06664","#faf2ce","#f3c748"][i%4])))
      + circle(0,0,11,"#6a3941") + circle(1,-1,7,"#f9a537"))
})
const ridge = (shade:string,y:number) => path(shade,`M0 ${y+58}L58 ${y+20}L124 ${y+45}L212 ${y}L325 ${y+67}L417 ${y+11}L480 ${y+32}V300H0Z`)
const waves = (shade:string,top:number) => sequence(14,i => stroke(shade,2,`M${(i*149)%393} ${top+i*6}h${30+i*3}`))
const cover = (sky:string,sea:string,sun:string,night=false) => frame(sky,night ? "#7196ab" : "#fbd99d",
  (night ? stars : "") + circle(243,108,54,sun) + ridge("#694e6680",118) + ridge("#344965",154)
  + rect(0,196,480,105,0,sea) + waves("#fff6dc59",204)
  + sequence(6,i => stroke(sun,4,`M${226+i*2} ${201+i*9}h${34-i*4}`))
  + path("#172e3f","M0 228 L65 235 L145 287 L240 300H0M480 205 L410 245 L304 300H480"))
const record = (base:string,focus:string,other:string) => frame(base,focus,
  sequence(9,i => circle(240,150,133-12*i,i%2 ? base:other)) + circle(240,150,69,"#182536")
  + circle(240,150,37,focus) + circle(240,150,9,base) + stroke(other,6,"M280 266L350 42"))
const artwork: Record<string,string> = {
  apples: studio("#fae8dc",group("translate(170 -9) scale(.78)",apple)+group("translate(-21 5)",apple)),
  milk: studio("#e0efff",path("#73a6d6","M174 92L208 55H292L310 96V228L267 244H174Z")
    + rect(174,94,93,150,0,"#f6fbff")+rect(205,42,90,16,3,"#205789")
    + path("#90c8e5","M174 94L207 56H294L267 94Z") + circle(220,159,33,"#f5c66a")
    + stroke("#fff7df",6,"M220 177V140 M220 168L205 154M220 159L233 145")+rect(192,209,57,7,4,"#216187")),
  bread: studio("#f8ead3",oval(240,178,144,66,"#9b511f")+oval(240,158,143,75,"#cb8138")
    +oval(240,144,132,63,"#eda655")+sequence(4,i => path("#965019",`M${151+58*i} 114q-23 33 18 61q-14-36-3-67Z`))
    +sequence(54,i => oval(135+(57*i)%204,116+(i*29)%62,2,1.3,"#ffdeb3"))),
  bananas: studio("#f6edcd",sequence(3,i => group(`rotate(${(i-1)*12} 326 85)`,
    stroke("#73502f",17,"M331 61L323 95")+path(["#d88e10","#efb41e","#ffcf36"][i],
      "M314 85 Q286 204 117 168 Q112 172 115 180 Q236 305 332 95Z")+stroke("#ffe591",6,"M300 145Q241 244 140 185")))),
  coffee: studio("#f5e4db",path("#57382a","M173 60H307L323 237L162 232Z")+path("#a76a43","M173 60L283 65L289 235L162 232Z")
    +rect(169,42,141,23,3,"#4c3328")+rect(182,111,90,81,6,"#fff2cc")+oval(227,152,19,26,"#634032")
    +stroke("#c3916d",3,"M228 129Q213 141 227 151Q241 163 225 175")),
  eggs: studio("#e1eee9",rect(71,66,338,112,32,"#99b6ac")+rect(86,82,308,78,18,"#d8e2d7")
    + sequence(6,i => oval(110+i*52,177-(i%2)*6,25,39,["#bb7951","#e1a979","#d9945b"][i%3]))
    +path("#789889","M62 182H417L390 242H88Z")+rect(63,179,354,14,6,"#c0d1bf")+rect(188,190,106,40,2,"#fff5da")),
  bike: studio("#c2dfd4",bike),
  desk: studio("#f4d7bc",path("#c88347","M78 116L138 58H376L405 116Z")
    +rect(75,108,330,37,3,"#995430")+rect(107,144,25,94,1,"#66331e")+rect(343,144,25,94,1,"#66331e")
    +rect(96,113,138,26,1,"#c97c43")+rect(244,113,138,26,1,"#c97c43")+circle(165,125,4,"#ffdf92")+circle(312,125,4,"#ffdf92")),
  chair: studio("#c6dfed",stroke("#223942",10,"M137 118L321 240M326 118L155 240M149 49L184 221M326 49L290 221")
    +path("#df693e","M147 48H328L320 126H162Z")+path("#af3f2d","M121 137H348L321 172H154Z")
    +stroke("#e6ac65",4,"M158 62H314")),
  sedan:studio("#cae7f2",path("#3465a2","M54 158L83 110L138 102L181 57H303L352 105L404 119L428 172L401 196H68Z")
    +path("#bdd8da","M162 101L191 67H235V101ZM246 67H296L332 101H246Z")
    +circle(139,195,37,"#252933")+circle(344,195,37,"#252933")+circle(139,195,18,"#bac7cf")+circle(344,195,18,"#bac7cf")
    +stroke("#1d4258",5,"M175 45H315M196 45V57M291 45V57")),
  sunrise:cover("#ed9074","#458da2","#fff3b3"),
  garden:frame("#add5b2","#295444",flowers),
  prints:record("#f6cf93","#d46445","#365d72"),
  picnic:frame("#9ed9ec","#e2f9d4",circle(302,106,53,"#fff9c5")+ridge("#7fa968",112)
    +oval(240,309,360,139,"#639b53")+path("#fff1d6","M167 205H310L373 276H107Z")
    +sequence(5,i => rect(168+i*31,214,14,48,0,"#de6254"))+group("translate(140 164) scale(.32)",apple)),
  club:frame("#f0cd87","#477c59",flowers), movie:cover("#342e67","#214b65","#ffeca6",true),
  moon:cover("#161d41","#36436e","#ffe6ae",true), summer:record("#f28b5f","#ebcf74","#277883"),blue:record("#123f74","#48b9ba","#607ce1"),
  meteor:frame("#091933","#4c4273",stars+sequence(6,i => stroke(i%2 ? "#a3d5ee" : "#f5f6f5",i%2 ? 1.4 : 2.5,`M${145+i*53} ${45+i%3*62}l-${28+i*9} ${19+i*6}`))
    + path("#071327","M0 219 108 201 151 243 221 189 314 230 377 196 480 222V300H0Z")),
  aurora:frame("#041027","#094963",stars+sequence(86,i => stroke("#5ef4aa31",6,
    `M${i*6} ${65+22*Math.sin(i*.2)}l-10 ${115+18*Math.cos(i*.37)}`))
    + path("#061328","M0 193 137 224 191 183 248 219 305 193 377 221 480 173V300H0Z")),
  lunar:frame("#211d33","#494563",stars+circle(240,150,108,"#ddd9ce")
    + circle(282,145,99,"#302e44")+sequence(8,i=>circle(163+i*13,140+75*Math.cos(1.3+i*.15),3+i%4*2,"#a4a3a021"))),
  solar:frame("#081429","#392c57",stars+circle(103,150,82,"#ffbe4d")
    +sequence(7,i => circle(204+37*i,150,5+[0,3,2,1,11,9,4][i],["#f1b98b","#83e1ee","#dc6445","#e49b56"][i%4]))),
  sky:frame("#07112d","#9c8faf",stars+circle(222,87,16,"#ffe59430")+circle(222,87,5,"#fff8ac")
    +ridge("#293152",147)+ridge("#131e39",189)),
  eclipse:frame("#070e23","#282643",stars+sequence(16,i =>circle(240,150,117-i*2,"#ffa84d0d"))
    +circle(240,150,89,"#ffe4b0")+circle(234,147,87,"#080f1d"))
}

// spec/index.md, "Story: Find and select"
export function illustration(site: Site, row: Item) {
  if (!["instagram","facebook","tiktok","youtube","spotify","instacart","craigslist"].includes(site.id)) return ""
  if (!Object.hasOwn(artwork,row.id)) return ""
  return "/previews/" + row.id + ".svg"
}

export function preview(path: string) {
  const name = /^\/previews\/([a-z]+)\.svg$/.exec(path)?.[1]
  return name && Object.hasOwn(artwork,name) ? artwork[name] : undefined
}
