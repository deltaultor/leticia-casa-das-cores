'use strict';
/* Letícia — A Casa das Cores (PWA iOS)
   Porte fiel do jogo Android original: 10 encomendas, mistura subtrativa de
   pigmentos, orçamento de gotas, conta-gotas, desfazer, dicas, estrelas,
   galeria antes/depois e assinatura final. Sem internet, sem anúncios,
   sem coleta de dados. Progresso salvo em localStorage. */
const VW = 1600, VH = 900;
const S_MENU=0,S_HOW=1,S_LEVELS=2,S_GALLERY=3,S_INTRO=4,S_PLAY=5,S_PAUSE=6,S_WIN=7,S_FAIL=8,S_FINAL=9;
const A_PLAY=1,A_LEVELS=2,A_HOW=3,A_GALLERY=4,A_SOUND=5,A_MENU=6,A_LEVEL=7,A_START=8,A_PAUSE=9,
      A_RESUME=10,A_RESTART=11,A_PLUS=12,A_MINUS=13,A_PAINT=14,A_CLEAR=15,A_DROPPER=16,A_UNDO=17,
      A_HINT=18,A_DELIVER=19,A_NEXT=20,A_RETRY=21;
// pigmentos: Vermelho, Azul, Amarelo, Branco, Preto, Verde, Laranja, Violeta, Marrom
const PIG_NAME=["Vermelho","Azul","Amarelo","Branco","Preto","Verde","Laranja","Violeta","Marrom"];
const PIG_RGB=[[227,66,52],[43,72,160],[245,197,66],[250,248,242],[35,32,38],
               [62,142,84],[238,128,45],[122,82,160],[146,96,56]];

const canvas=document.getElementById('game'), ctx=canvas.getContext('2d');
let scale=1,offX=0,offY=0,cssW=0,cssH=0;
function resize(){
  const dpr=Math.min(window.devicePixelRatio||1,3);
  cssW=window.innerWidth; cssH=window.innerHeight;
  canvas.width=Math.round(cssW*dpr); canvas.height=Math.round(cssH*dpr);
  canvas.style.width=cssW+'px'; canvas.style.height=cssH+'px';
  scale=Math.min(cssW/VW,cssH/VH);
  offX=(cssW-VW*scale)/2; offY=(cssH-VH*scale)/2;
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
window.addEventListener('resize',resize);
window.addEventListener('orientationchange',()=>setTimeout(resize,60));
resize();

// ---------- cores (inteiros 0xAARRGGBB, como no original) ----------
const R=c=>(c>>16)&255, G=c=>(c>>8)&255, B=c=>c&255, AL=c=>((c>>>24)&255)/255;
const rgb=(r,g,b)=>((255<<24)|(r<<16)|(g<<8)|b)>>>0;
const css=c=>`rgba(${R(c)},${G(c)},${B(c)},${AL(c)})`;
function shade(c,f){const cl=v=>Math.min(255,Math.max(0,Math.round(v*f)));return rgb(cl(R(c)),cl(G(c)),cl(B(c)));}
const withAlpha=(c,a)=>(((a&255)<<24)|(c&0xFFFFFF))>>>0;

// ---------- mistura subtrativa (média geométrica ponderada) ----------
function mixColor(drops){
  let tot=0; for(const d of drops) tot+=d;
  if(tot===0) return 0;
  const out=[0,0,0];
  for(let ch=0;ch<3;ch++){
    let s=0;
    for(let i=0;i<9;i++) if(drops[i]>0) s+=drops[i]*Math.log(Math.max(PIG_RGB[i][ch],1)/255);
    out[ch]=Math.min(255,Math.max(0,Math.round(255*Math.exp(s/tot))));
  }
  return rgb(out[0],out[1],out[2]);
}
function colorDist(a,b){
  const dr=R(a)-R(b),dg=G(a)-G(b),db=B(a)-B(b);
  return Math.sqrt(0.30*dr*dr+0.59*dg*dg+0.11*db*db);
}

// ---------- formas ----------
const rect=(x,y,w,h)=>[x,y,x+w,y,x+w,y+h,x,y+h];
const poly=(...p)=>p;
function ell(cx,cy,rx,ry){const p=[];for(let i=0;i<24;i++){const a=i/24*Math.PI*2;p.push(cx+Math.cos(a)*rx,cy+Math.sin(a)*ry);}return p;}
function arch(x,y,w,h){
  const p=[x,y+h,x,y+w/2];
  for(let i=1;i<12;i++){const a=Math.PI-i/12*Math.PI;p.push(x+w/2+Math.cos(a)*w/2,y+w/2-Math.sin(a)*w/2);}
  p.push(x+w,y+w/2,x+w,y+h); return p;
}
const trap=(x,y,w,h,inset)=>[x+inset,y,x+w-inset,y,x+w,y+h,x,y+h];

function sf(name,colorName,recipe,...shapes){
  const parts=recipe.split(',').map(v=>parseInt(v.trim(),10));
  const rec=new Array(9).fill(0); parts.forEach((v,i)=>{if(i<9)rec[i]=v;});
  let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
  for(const sh of shapes) for(let i=0;i<sh.length;i+=2){
    minX=Math.min(minX,sh[i]);maxX=Math.max(maxX,sh[i]);
    minY=Math.min(minY,sh[i+1]);maxY=Math.max(maxY,sh[i+1]);
  }
  return {name,colorName,recipe:rec,target:mixColor(rec),shapes,
          bbox:{left:minX,top:minY,right:maxX,bottom:maxY,
                width:maxX-minX,height:maxY-minY,cx:(minX+maxX)/2,cy:(minY+maxY)/2},
          painted:0,hasPaint:false,bestDist:999,accepted:false,lastRecipe:null,paintCount:0};
}
function ph(name,client,request,tip,mask,perfect,accept,budget,par,autoHint,meterExact){
  return {name,client,request,tip,avail:[...mask].map(ch=>ch==='1'),
          perfect,accept,budget,par,autoHint,meterExact,surfs:[]};
}

// ---------- as 10 encomendas ----------
// Receita = gotas de Vermelho,Azul,Amarelo,Branco,Preto,Verde,Laranja,Violeta,Marrom
function makePhase(idx){
  let p;
  switch(idx){
    case 0:
      p=ph("Fachada ao Amanhecer","Dona Rosa, a vizinha",
        "Letícia, a casa está sem vida! Quero a fachada creme, telhado laranja e a porta azul. Só tenho vermelho, azul, amarelo e branco no depósito.",
        "Misture as cores primárias: vermelho+amarelo vira laranja, azul+amarelo vira verde. Branco clareia tudo.",
        "111100000",14,34,40,300,true,true);
      p.surfs.push(sf("Parede da fachada","Creme ensolarado","0,0,1,4,0,0,0,0,0",rect(250,320,540,400)));
      p.surfs.push(sf("Telhado","Laranja telha","2,0,1,0,0,0,0,0,0",poly(195,330,520,165,845,330,775,330,520,222,265,330)));
      p.surfs.push(sf("Porta","Azul sereno","0,2,0,2,0,0,0,0,0",arch(465,500,110,220)));
      p.surfs.push(sf("Molduras das janelas","Azul céu","0,1,0,3,0,0,0,0,0",rect(300,395,120,145),rect(620,395,120,145)));
      p.surfs.push(sf("Cerca","Rosa claro","1,0,0,4,0,0,0,0,0",rect(55,735,930,85)));
      p.surfs.push(sf("Arbustos","Verde oliva claro","0,1,2,0,0,0,0,0,0",ell(175,745,105,58),ell(865,745,105,58)));
      return p;
    case 1:
      p=ph("Sala de Estar","Seu Jorge, o síndico",
        "Quero a sala azul como o céu, com uma parede de destaque bem profunda. Trouxe também um pote de preto para escurecer os tons.",
        "Preto escurece rápido: uma gota já muda tudo. Para grafite, junte preto com um toque de azul.",
        "111110000",12,30,44,360,true,true);
      p.surfs.push(sf("Parede principal","Azul céu","0,1,0,3,0,0,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Parede de destaque","Azul profundo","0,3,0,1,0,0,0,0,0",rect(600,84,430,560)));
      p.surfs.push(sf("Cortinas","Branco quente","0,0,1,4,0,0,0,0,0",rect(85,140,72,370),rect(393,140,72,370)));
      p.surfs.push(sf("Moldura do quadro","Marrom escuro","1,0,0,0,2,0,0,0,0",rect(690,175,250,185)));
      p.surfs.push(sf("Sofá","Laranja queimado","2,0,1,0,0,0,0,0,0",rect(165,475,450,115),rect(165,565,450,125)));
      p.surfs.push(sf("Poltrona","Rosa chá claro","1,0,0,3,0,0,0,0,0",rect(730,520,215,95),rect(730,590,215,105)));
      p.surfs.push(sf("Tapete","Mostarda suave","0,0,2,1,1,0,0,0,0",ell(520,790,330,68)));
      return p;
    case 2:
      p=ph("Cozinha","Dona Rosa, a vizinha",
        "Cozinha fresca, Letícia! Verdes e turquesas, com um toque de vermelho maçã na fruteira. Comprei pigmento verde para você.",
        "O pigmento verde dá verdes vivos. Com azul e branco, vira turquesa; com amarelo, verde folha.",
        "111111000",11,27,46,380,true,true);
      p.surfs.push(sf("Parede","Menta","0,1,0,4,0,1,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Faixa de azulejos","Turquesa","0,1,0,2,0,1,0,0,0",rect(20,425,1010,85)));
      p.surfs.push(sf("Armários","Verde folha","0,0,1,0,0,2,0,0,0",rect(75,175,290,215),rect(675,175,290,215),rect(75,510,290,180),rect(675,510,290,180)));
      p.surfs.push(sf("Cortina da janela","Branco azulado","0,1,0,5,0,0,0,0,0",rect(445,130,150,265)));
      p.surfs.push(sf("Mesa","Amarelo manteiga","0,0,1,3,0,0,0,0,0",ell(520,625,215,52)));
      p.surfs.push(sf("Cadeiras","Coral","2,0,1,1,0,0,0,0,0",rect(285,600,85,150),rect(670,600,85,150)));
      p.surfs.push(sf("Fruteira","Vermelho maçã","2,0,0,0,0,0,0,0,0",ell(520,605,78,34)));
      return p;
    case 3:
      p=ph("Quarto","Clara, a filha da Dona Rosa",
        "Meu quarto dos sonhos: lavanda, pêssego e coral. Trouxe pigmento laranja para os tons quentinhos.",
        "Lavanda nasce de azul+vermelho com muito branco. Laranja com branco vira pêssego.",
        "111111100",10,25,50,400,true,true);
      p.surfs.push(sf("Parede","Lavanda suave","1,1,0,4,0,0,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Cortinas","Azul céu","0,1,0,3,0,0,0,0,0",rect(80,135,75,380),rect(375,135,75,380)));
      p.surfs.push(sf("Cabeceira","Violeta acinzentado","1,1,0,1,1,0,0,0,0",arch(520,320,420,300)));
      p.surfs.push(sf("Colcha","Pêssego","1,0,0,3,0,0,1,0,0",trap(470,565,520,190,45)));
      p.surfs.push(sf("Almofadas","Coral","2,0,0,1,0,0,1,0,0",rect(575,495,140,85),rect(745,495,140,85)));
      p.surfs.push(sf("Abajur","Dourado","0,0,3,0,0,0,1,0,0",trap(905,445,105,95,26)));
      p.surfs.push(sf("Tapete","Cinza azulado","0,1,0,3,1,0,0,0,0",ell(520,805,320,62)));
      return p;
    case 4:
      p=ph("Banheiro de Azulejos","Seu Jorge, o síndico",
        "Banheiro de spa, Letícia: azuis de piscina, lavanda nas toalhas e um dourado no espelho. Tem pigmento violeta novo na caixa.",
        "Violeta com branco vira lavanda. Para branco gelo, quase só branco com um sussurro de azul.",
        "111111110",9,23,48,420,true,true);
      p.surfs.push(sf("Azulejos da parede","Azul piscina","0,2,0,2,0,1,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Faixa decorativa","Turquesa profunda","0,1,0,0,1,2,0,0,0",rect(20,300,1010,62)));
      p.surfs.push(sf("Moldura do espelho","Dourado","0,0,2,0,0,0,1,0,0",arch(745,125,215,275)));
      p.surfs.push(sf("Toalhas","Lavanda","0,0,0,3,0,0,0,2,0",rect(545,200,78,215),rect(640,200,78,215)));
      p.surfs.push(sf("Armário","Verde sálvia","0,0,0,2,1,1,0,0,0",rect(745,450,230,245)));
      p.surfs.push(sf("Banheira","Branco gelo","0,1,0,6,0,0,0,0,0",trap(105,590,540,165,55),ell(375,592,270,42)));
      p.surfs.push(sf("Tapete","Rosa lavanda","1,0,0,3,0,0,0,1,0",ell(520,812,300,58)));
      return p;
    case 5:
      p=ph("Escritório e Atelier","Letícia (para si mesma)",
        "Agora é o meu canto! Tons terrosos e acolhedores, com o pigmento marrom que faltava. Capricho de artista.",
        "Marrom esquenta e dessatura. Com amarelo vira areia; com vermelho e preto, marrom café.",
        "111111111",9,22,45,420,true,true);
      p.surfs.push(sf("Parede","Areia","0,0,1,3,0,0,0,0,1",rect(20,84,1010,560)));
      p.surfs.push(sf("Quadro grande","Azul petróleo","0,2,0,0,1,1,0,0,0",rect(555,145,350,245)));
      p.surfs.push(sf("Estante","Madeira clara","0,0,1,0,0,0,0,0,3",rect(70,150,255,505)));
      p.surfs.push(sf("Cadeira","Verde oliva","0,0,1,0,0,2,0,0,1",rect(505,465,125,120),rect(505,565,125,95)));
      p.surfs.push(sf("Mesa","Terracota","2,0,1,0,0,0,0,0,1",rect(420,565,440,58)));
      p.surfs.push(sf("Luminária","Mostarda","0,0,3,0,0,0,1,0,1",trap(905,330,100,90,24)));
      p.surfs.push(sf("Tapete","Vinho","3,0,0,0,1,0,0,1,0",ell(620,800,330,65)));
      return p;
    case 6:
      p=ph("Varanda e Jardim","Dona Rosa, a vizinha",
        "Desafio, Letícia: a loja só tinha azul, amarelo, branco e verde. Quero a varanda alegre mesmo assim!",
        "Paleta limitada: só azul, amarelo, branco e verde. Pense nas proporções antes de gastar tinta.",
        "011101000",8,20,44,420,false,true);
      p.surfs.push(sf("Parede da varanda","Creme","0,0,1,4,0,0,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Porta","Verde garrafa","0,1,0,0,0,3,0,0,0",arch(455,295,140,385)));
      p.surfs.push(sf("Colunas","Azul céu pálido","0,1,0,5,0,0,0,0,0",rect(85,115,72,565),rect(893,115,72,565)));
      p.surfs.push(sf("Rede de descanso","Azul piscina","0,2,0,2,0,1,0,0,0",poly(175,500,440,500,415,585,310,625,200,585)));
      p.surfs.push(sf("Vasos","Verde vivo","0,0,1,0,0,3,0,0,0",trap(225,655,115,125,18),trap(705,655,115,125,18)));
      p.surfs.push(sf("Flores do canteiro","Amarelo vivo","0,0,3,0,0,1,0,0,0",ell(282,640,85,42),ell(762,640,85,42)));
      p.surfs.push(sf("Cerca do jardim","Amarelo manteiga","0,0,3,2,0,0,0,0,0",rect(20,800,1010,80)));
      return p;
    case 7:
      p=ph("Quarto de Hóspedes","Madame Violeta, cliente exigente",
        "Sou muito exigente com cor, querida. Quero harmonia complementar: sálvia com terracota, tons dessaturados e nada berrante.",
        "Cliente exigente: tolerância apertada. Dessature com preto, marrom ou a cor complementar.",
        "111111111",7,17,46,460,false,true);
      p.surfs.push(sf("Parede","Sálvia acinzentado","0,1,0,3,1,1,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Cortinas","Cinza quente","0,0,0,4,1,0,0,0,1",rect(75,130,78,390),rect(377,130,78,390)));
      p.surfs.push(sf("Cabeceira","Terracota suave","1,0,0,2,0,0,1,0,1",arch(515,315,430,305)));
      p.surfs.push(sf("Colcha","Areia rosada","1,0,0,4,0,0,0,0,1",trap(465,560,530,195,45)));
      p.surfs.push(sf("Almofadas","Mostarda velha","0,0,2,0,0,0,1,0,1",rect(575,490,145,88),rect(750,490,145,88)));
      p.surfs.push(sf("Poltrona","Ameixa","1,0,0,0,1,0,0,2,0",rect(120,545,200,90),rect(120,615,200,100)));
      p.surfs.push(sf("Tapete","Azul acinzentado","0,2,0,2,1,0,0,0,0",ell(650,810,320,60)));
      return p;
    case 8:
      p=ph("Escadaria e Corredor","Madame Violeta, cliente exigente",
        "O corredor pede tons quase-brancos e cinzas coloridos, querida. E desta vez, sem medidor exato: confie no seu olho.",
        "Sem % de semelhança: só o medidor frio→quente. Tons sutis pedem muito branco e paciência.",
        "111111111",6,15,52,500,false,false);
      p.surfs.push(sf("Parede do corredor","Gelo rosado","1,0,0,6,0,0,0,0,0",rect(20,84,1010,560)));
      p.surfs.push(sf("Parede da escada","Cinza azulado claro","0,1,0,5,1,0,0,0,0",poly(430,644,1030,644,1030,84,760,84)));
      p.surfs.push(sf("Porta do fundo","Verde petróleo","0,2,0,0,1,1,0,0,0",arch(85,295,150,385)));
      p.surfs.push(sf("Quadros da parede","Verde velho","0,0,1,1,0,1,0,0,1",rect(290,175,130,165),rect(455,140,130,165)));
      p.surfs.push(sf("Degraus","Marrom acinzentado","0,0,0,2,1,0,0,0,2",
        poly(430,780,430,720,520,720,520,660,610,660,610,600,700,600,700,540,790,540,790,480,880,480,880,420,970,420,970,780)));
      p.surfs.push(sf("Corrimão","Grafite","0,0,0,1,3,0,0,0,0",poly(420,700,975,395,975,440,420,745)));
      p.surfs.push(sf("Luminárias","Âmbar","0,0,2,0,0,0,2,0,1",trap(310,400,85,75,20),trap(700,215,85,75,20)));
      p.surfs.push(sf("Tapete do corredor","Vinho suave","2,1,0,2,1,0,0,0,0",poly(60,880,180,700,430,700,560,880)));
      return p;
    default:
      p=ph("Fachada ao Entardecer","Toda a rua",
        "A grande final, Letícia: a casa inteira ao entardecer, céu rosado, janelas acesas e a porta azul-noite. Assine sua obra!",
        "Harmonia quente e fria: céu e telhado quentes, porta e cerca frios. O olho manda, sem medidor exato.",
        "111111111",6,15,48,520,false,false);
      p.surfs.push(sf("Céu do entardecer","Rosa do entardecer","1,0,0,0,0,0,1,2,0",rect(20,84,1010,500)));
      p.surfs.push(sf("Parede da fachada","Rosa chá","1,0,0,3,0,0,0,0,1",rect(250,320,540,400)));
      p.surfs.push(sf("Telhado","Telha","2,0,0,0,0,0,1,0,2",poly(195,330,520,165,845,330,775,330,520,222,265,330)));
      p.surfs.push(sf("Molduras das janelas","Creme","0,0,1,4,0,0,0,0,0",rect(295,390,130,155),rect(615,390,130,155)));
      p.surfs.push(sf("Luz das janelas","Âmbar dourado","0,0,3,0,0,0,2,0,0",rect(312,407,96,121),rect(632,407,96,121)));
      p.surfs.push(sf("Porta","Azul noite","0,3,0,0,2,0,0,0,0",arch(465,500,110,220)));
      p.surfs.push(sf("Arbustos","Verde escuro","0,1,0,0,1,2,0,0,0",ell(175,745,105,58),ell(865,745,105,58)));
      p.surfs.push(sf("Cerca","Cinza grafite","0,0,0,2,2,0,0,0,0",rect(55,800,930,80)));
      return p;
  }
}

// ---------- estado e progresso (localStorage) ----------
const store={
  get(k,d){try{const v=localStorage.getItem('leticia_cores_'+k);return v===null?d:JSON.parse(v);}catch(e){return d;}},
  set(k,v){try{localStorage.setItem('leticia_cores_'+k,JSON.stringify(v));}catch(e){}}
};
let state=S_MENU, soundOn=store.get('sound',true), time=0, drawLayer=0;
let unlocked=store.get('unlocked',0);
let stars=Array.from({length:10},(_,i)=>store.get('stars'+i,0));
let bestScore=Array.from({length:10},(_,i)=>store.get('score'+i,0));
let phaseIdx=0, cur=null, bucket=new Array(9).fill(0);
let budgetLeft=0, selected=0, hintsUsed=0, elapsed=0, dropperMode=false;
let message='', messageT=0, revealedHint=null;
let animSurf=null, animT=1, animFrom=0, animTo=0, pendingMsg=null, pendingKind=0;
let winScore=0,winStars=0,winEconomy=0,winTimeBonus=0,winHintPenalty=0,winAvgDist=0;
let musicT=0,musicStep=0;
let buttons=[], particles=[], undoStack=[];
function saveProgress(){
  store.set('unlocked',unlocked);
  for(let i=0;i<10;i++){store.set('stars'+i,stars[i]);store.set('score'+i,bestScore[i]);}
}
// RNG com semente (respingos/decoração estáveis, como no original)
function seeded(seed){let s=seed>>>0||1;return{next(){s=(s*1664525+1013904223)>>>0;return s/4294967296;},
  nextInt(n){return Math.floor(this.next()*n);}};}
const rnd=seeded(1234567);

function similarity(dist){
  if(!cur) return Math.max(0,Math.round(100-dist*0.7));
  if(dist<=cur.perfect) return Math.round(95+5*(1-dist/Math.max(1,cur.perfect)));
  if(dist<=cur.accept){const f=(cur.accept-dist)/Math.max(1,cur.accept-cur.perfect);return Math.round(80+15*f);}
  return Math.max(0,Math.round(80-(dist-cur.accept)*0.9));
}
const bucketTotal=()=>bucket.reduce((a,b)=>a+b,0);
const countAvail=()=>cur.avail.filter(Boolean).length;

// ---------- som (WebAudio; só após o primeiro toque, como o iOS exige) ----------
let audioCtx=null;
function ensureAudio(){
  if(!audioCtx){const AC=window.AudioContext||window.webkitAudioContext; if(AC) audioCtx=new AC();}
  if(audioCtx&&audioCtx.state==='suspended') audioCtx.resume();
}
function beep(freqs,dur,vol){
  if(!soundOn||!audioCtx) return;
  try{
    let t=audioCtx.currentTime+0.01;
    for(const f of freqs){
      const o=audioCtx.createOscillator(), g=audioCtx.createGain();
      o.type='sine'; o.frequency.value=f;
      g.gain.setValueAtTime(0,t);
      g.gain.linearRampToValueAtTime(vol,t+dur*0.35);
      g.gain.linearRampToValueAtTime(0,t+dur);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t+dur+0.02);
      t+=dur;
    }
  }catch(e){}
}
const sClick=()=>beep([700],0.04,0.14);
const sDrop=pig=>beep([500+pig*70,900+pig*70],0.05,0.16);
const sBrush=()=>beep([320,260,380,300],0.09,0.13);
const sPerfect=()=>beep([1046,1318,1568,2093],0.09,0.24);
const sGood=()=>beep([784,1046,1318],0.09,0.22);
const sOk=()=>beep([659,880],0.09,0.20);
const sFar=()=>beep([330,262],0.12,0.20);
const sWin=()=>beep([523,659,784,1046,784,1046,1318],0.14,0.26);
const sError=()=>beep([220,185],0.11,0.20);
function setMessage(m){message=m;messageT=4.5;}

function sparkle(s){
  const cols=[0xFFFFD166,0xFFFF8FA3,0xFF8FE3C0,0xFF9FD8FF,0xFFFFFFFF];
  for(let i=0;i<26;i++) particles.push({
    x:s.bbox.cx+(rnd.next()-0.5)*s.bbox.width*0.7,
    y:s.bbox.cy+(rnd.next()-0.5)*s.bbox.height*0.7,
    vx:(rnd.next()-0.5)*160, vy:-60-rnd.next()*160,
    life:0.7+rnd.next()*0.7, size:4+rnd.next()*6, color:cols[rnd.nextInt(cols.length)]});
}
function confetti(){
  const cols=[0xFFE34234,0xFF2B48A0,0xFFF5C542,0xFF3E8E54,0xFFEE802D,0xFF7A52A0];
  for(let i=0;i<90;i++) particles.push({
    x:rnd.next()*VW, y:-20-rnd.next()*300,
    vx:(rnd.next()-0.5)*90, vy:60+rnd.next()*120,
    life:2.4+rnd.next()*1.6, size:5+rnd.next()*7, color:cols[rnd.nextInt(cols.length)]});
}

// ---------- lógica do jogo ----------
function startPhase(idx){
  phaseIdx=idx; cur=makePhase(idx);
  bucket=new Array(9).fill(0); budgetLeft=cur.budget; selected=0;
  hintsUsed=0; elapsed=0; dropperMode=false; revealedHint=null;
  animSurf=null; animT=1; pendingMsg=null; pendingKind=0;
  undoStack=[]; particles=[]; message=''; messageT=0;
  state=S_INTRO;
}
const allAccepted=()=>cur&&cur.surfs.every(s=>s.accepted);
const acceptedCount=()=>cur.surfs.filter(s=>s.accepted).length;
function surfPoints(s){
  if(!s.hasPaint) return 0;
  if(s.bestDist<=cur.perfect) return 1000;
  if(s.bestDist<=cur.accept){
    const f=(cur.accept-s.bestDist)/Math.max(1,cur.accept-cur.perfect);
    return Math.round(400+600*f);
  }
  return Math.max(40,Math.round(320-s.bestDist*2));
}
const currentScore=()=>cur.surfs.reduce((t,s)=>t+surfPoints(s),0);

function addDrop(pig){
  if(animSurf) return;
  if(bucket[pig]>=12){setMessage('Máximo de 12 gotas de '+PIG_NAME[pig]+'.');sError();return;}
  if(bucketTotal()>=16){setMessage('O balde está cheio (16 gotas). Pinte ou limpe.');sError();return;}
  bucket[pig]++; revealedHint=null; sDrop(pig);
}
function removeDrop(pig){
  if(animSurf) return;
  if(bucket[pig]>0){bucket[pig]--;revealedHint=null;sClick();}
}
function paint(){
  if(animSurf) return;
  const tot=bucketTotal();
  if(tot===0){setMessage('O balde está vazio: adicione gotas de pigmento.');sError();return;}
  if(tot>budgetLeft){
    setMessage('Tinta insuficiente: a mistura usa '+tot+' gotas e restam '+budgetLeft+'.');
    sError();return;
  }
  const s=cur.surfs[selected];
  const col=mixColor(bucket), dist=colorDist(col,s.target);
  undoStack.push({s,prevColor:s.painted,prevHas:s.hasPaint,prevBest:s.bestDist,
                  prevAcc:s.accepted,cost:tot,prevRecipe:s.lastRecipe});
  budgetLeft-=tot;
  animFrom=s.hasPaint?s.painted:0xFFCFC9C2; animTo=col;
  s.painted=col; s.hasPaint=true; s.paintCount++;
  s.lastRecipe=bucket.slice();
  if(dist<s.bestDist) s.bestDist=dist;
  if(dist<=cur.accept) s.accepted=true;
  bucket=new Array(9).fill(0); revealedHint=null;
  animSurf=s; animT=0; sBrush();
  const sim=similarity(dist);
  if(dist<=cur.perfect){pendingKind=1;pendingMsg='✨ Perfeito! '+s.name+' no tom exato ('+sim+'%).';}
  else if(dist<=cur.perfect*1.8){pendingKind=2;pendingMsg='Ótimo! '+s.name+' aprovada ('+sim+'%).';}
  else if(dist<=cur.accept){pendingKind=3;pendingMsg='Bom, '+s.name+' aprovada ('+sim+'%). Dá para refinar repintando.';}
  else{pendingKind=4;pendingMsg='Longe do tom ('+sim+'%). '+hintFor(col,s.target);}
}
function undo(){
  if(animSurf||undoStack.length===0){
    if(undoStack.length===0){setMessage('Nada para desfazer.');sError();}
    return;
  }
  const u=undoStack.pop();
  u.s.painted=u.prevColor; u.s.hasPaint=u.prevHas; u.s.bestDist=u.prevBest;
  u.s.accepted=u.prevAcc; u.s.lastRecipe=u.prevRecipe;
  budgetLeft+=u.cost; selected=cur.surfs.indexOf(u.s);
  setMessage('Pintura desfeita: '+u.cost+' gotas devolvidas ao orçamento.');
  sClick();
  if(state===S_FAIL) state=S_PLAY;
}
function hintFor(col,target){
  const dist=colorDist(col,target);
  if(dist<=cur.perfect) return 'Perfeito! Pode pintar sem medo.';
  const lumC=0.3*R(col)+0.59*G(col)+0.11*B(col);
  const lumT=0.3*R(target)+0.59*G(target)+0.11*B(target);
  let sb='';
  if(lumT-lumC>26) sb+='Está escuro demais: adicione branco. ';
  else if(lumC-lumT>26) sb+='Está claro demais: mais pigmento ou um toque de preto. ';
  const d=[R(target)-R(col),G(target)-G(col),B(target)-B(col)];
  let mi=0; for(let i=1;i<3;i++) if(Math.abs(d[i])>Math.abs(d[mi])) mi=i;
  if(Math.abs(d[mi])>18){
    if(mi===0) sb+=d[0]>0?'Falta calor: um toque de vermelho ou laranja.'
                          :'Vermelho demais: equilibre com azul, verde ou branco.';
    else if(mi===1) sb+=d[1]>0?'Falta verde/amarelo para chegar no tom.'
                               :'Verde demais: equilibre com vermelho ou violeta.';
    else sb+=d[2]>0?'Falta azul (ou violeta) na mistura.'
                    :'Azul demais: equilibre com amarelo ou laranja.';
  }else if(sb.length===0){
    sb+='Quase lá: ajuste uma gota de cada vez e observe o medidor.';
  }
  const spreadC=Math.max(R(col),G(col),B(col))-Math.min(R(col),G(col),B(col));
  const spreadT=Math.max(R(target),G(target),B(target))-Math.min(R(target),G(target),B(target));
  if(spreadC-spreadT>55&&sb.length<55)
    sb+=' Está vivo demais: um toque de preto, marrom ou da cor complementar acinzenta.';
  return sb.trim();
}
function useHint(){
  if(cur.autoHint){
    setMessage('Nesta encomenda as dicas são gratuitas — veja abaixo do medidor.');
    sClick();return;
  }
  if(bucketTotal()===0){
    setMessage('Misture algo no balde primeiro, depois peça a dica.');
    sError();return;
  }
  hintsUsed++;
  revealedHint=hintFor(mixColor(bucket),cur.surfs[selected].target);
  setMessage('Dica da mestra (-150 pts): '+revealedHint);
  sGood();
}
function deliver(){
  if(!allAccepted()){
    setMessage('Ainda faltam superfícies aprovadas: '+acceptedCount()+'/'+cur.surfs.length+'.');
    sError();return;
  }
  winAvgDist=cur.surfs.reduce((a,s)=>a+s.bestDist,0)/cur.surfs.length;
  winEconomy=budgetLeft*12;
  winTimeBonus=Math.min(600,Math.max(0,Math.round((cur.par-elapsed)*2)));
  winHintPenalty=hintsUsed*150;
  winScore=Math.max(0,currentScore()+winEconomy+winTimeBonus-winHintPenalty);
  if(winAvgDist<=cur.perfect*1.5&&hintsUsed===0) winStars=3;
  else if(winAvgDist<=cur.accept*0.75) winStars=2;
  else winStars=1;
  if(winStars>stars[phaseIdx]) stars[phaseIdx]=winStars;
  if(winScore>bestScore[phaseIdx]) bestScore[phaseIdx]=winScore;
  if(phaseIdx+1>unlocked&&phaseIdx<9) unlocked=phaseIdx+1;
  saveProgress();
  state=S_WIN; confetti(); sWin();
}
function pointInShape(p,x,y){
  let inside=false; const n=p.length/2;
  for(let i=0,j=n-1;i<n;j=i++){
    const xi=p[i*2],yi=p[i*2+1],xj=p[j*2],yj=p[j*2+1];
    if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
  }
  return inside;
}
function surfAt(x,y){
  for(let i=cur.surfs.length-1;i>=0;i--){
    const s=cur.surfs[i];
    for(const sh of s.shapes) if(pointInShape(sh,x,y)) return s;
  }
  // tolerância de toque: superfície menor cuja caixa (expandida) contém o toque
  let best=null,bestArea=1e18;
  for(const s of cur.surfs){
    const b=s.bbox,pad=22;
    if(x>=b.left-pad&&x<=b.right+pad&&y>=b.top-pad&&y<=b.bottom+pad){
      const area=b.width*b.height;
      if(area<bestArea){bestArea=area;best=s;}
    }
  }
  return best;
}
function handleAction(action,arg){
  switch(action){
    case A_PLAY:{
      let next=Math.min(unlocked,9);
      for(let i=0;i<10;i++) if(stars[i]===0&&i<=unlocked){next=i;break;}
      sClick();startPhase(next);break;
    }
    case A_LEVELS:state=S_LEVELS;sClick();break;
    case A_HOW:state=S_HOW;sClick();break;
    case A_GALLERY:state=S_GALLERY;sClick();break;
    case A_MENU:state=S_MENU;sClick();break;
    case A_SOUND:
      soundOn=!soundOn;store.set('sound',soundOn);
      if(soundOn)sClick();
      break;
    case A_LEVEL:sClick();startPhase(arg);break;
    case A_START:state=S_PLAY;sClick();
      setMessage('Toque numa superfície, misture as gotas e pinte!');break;
    case A_PAUSE:if(state===S_PLAY){state=S_PAUSE;sClick();}break;
    case A_RESUME:state=S_PLAY;sClick();break;
    case A_RESTART:case A_RETRY:sClick();startPhase(phaseIdx);state=S_PLAY;break;
    case A_PLUS:addDrop(arg);break;
    case A_MINUS:removeDrop(arg);break;
    case A_PAINT:paint();break;
    case A_CLEAR:
      if(bucketTotal()>0){bucket=new Array(9).fill(0);revealedHint=null;setMessage('Balde limpo.');sClick();}
      break;
    case A_DROPPER:
      dropperMode=!dropperMode;
      setMessage(dropperMode?'Conta-gotas: toque numa superfície já pintada.':'Conta-gotas guardado.');
      sClick();break;
    case A_UNDO:undo();break;
    case A_HINT:useHint();break;
    case A_DELIVER:deliver();break;
    case A_NEXT:
      sClick();
      if(phaseIdx>=9){state=S_FINAL;confetti();sWin();}
      else startPhase(phaseIdx+1);
      break;
  }
}
function tapAt(x,y){
  let maxLayer=0;
  for(const b of buttons) maxLayer=Math.max(maxLayer,b.layer);
  for(let i=buttons.length-1;i>=0;i--){
    const b=buttons[i];
    if(b.layer!==maxLayer||!b.enabled) continue;
    const r=b.hit||b.r;
    if(x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h){handleAction(b.action,b.arg);return b;}
  }
  if(state===S_PLAY&&!animSurf&&x<1050&&y>64){
    const s=surfAt(x,y);
    if(s){
      if(dropperMode){
        if(s.hasPaint&&s.lastRecipe){
          bucket=s.lastRecipe.slice();dropperMode=false;
          selected=cur.surfs.indexOf(s);
          setMessage('Conta-gotas: copiei a mistura de '+s.name+' para o balde.');
          sGood();
        }else{setMessage(s.name+' ainda não foi pintada.');sError();}
      }else{
        selected=cur.surfs.indexOf(s);revealedHint=null;sClick();
        if(s.accepted) setMessage(s.name+' já aprovada ('+similarity(s.bestDist)+'%). Repinte se quiser refinar.');
      }
    }
  }
  return null;
}

// ---------- desenho: utilidades ----------
const FONT='system-ui,"Segoe UI",Roboto,"DejaVu Sans","Noto Color Emoji",sans-serif';
function setFont(size){ctx.font=`700 ${size}px ${FONT}`;}
function txt(s,x,y,size,color){setFont(size);ctx.fillStyle=css(color);ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillText(s,x,y);}
function txtL(s,x,y,size,color){setFont(size);ctx.fillStyle=css(color);ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillText(s,x,y);}
function txtR(s,x,y,size,color){setFont(size);ctx.fillStyle=css(color);ctx.textAlign='right';ctx.textBaseline='alphabetic';ctx.fillText(s,x,y);}
function textW(s,size){setFont(size);return ctx.measureText(s).width;}
function wrap(s,x,y,maxW,size,color,lineH){
  const words=s.split(' ');let line='',cy=y;
  for(const w of words){
    const test=line===''?w:line+' '+w;
    if(textW(test,size)>maxW&&line!==''){txtL(line,x,cy,size,color);cy+=lineH;line=w;}
    else line=test;
  }
  if(line!=='') txtL(line,x,cy,size,color);
  return cy;
}
function rrPath(x,y,w,h,rad){
  const p=new Path2D(),r=Math.min(rad,w/2,h/2);
  p.moveTo(x+r,y);p.lineTo(x+w-r,y);p.arcTo(x+w,y,x+w,y+r,r);
  p.lineTo(x+w,y+h-r);p.arcTo(x+w,y+h,x+w-r,y+h,r);
  p.lineTo(x+r,y+h);p.arcTo(x,y+h,x,y+h-r,r);
  p.lineTo(x,y+r);p.arcTo(x,y,x+r,y,r);p.closePath();
  return p;
}
function rr(x,y,w,h,rad,color){ctx.fillStyle=(typeof color==='string'||typeof color==='object')?color:css(color);ctx.fill(rrPath(x,y,w,h,rad));}
function rrStroke(x,y,w,h,rad,color,lw){
  ctx.strokeStyle=css(color);ctx.lineWidth=lw;ctx.setLineDash([]);
  ctx.stroke(rrPath(x,y,w,h,rad));
}
function circle(x,y,rad,color){ctx.fillStyle=(typeof color==='string'||typeof color==='object')?color:css(color);ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.fill();}
function circleStroke(x,y,rad,color,lw){ctx.strokeStyle=css(color);ctx.lineWidth=lw;ctx.setLineDash([]);ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.stroke();}
function oval(x,y,w,h,color){ctx.fillStyle=(typeof color==='string'||typeof color==='object')?color:css(color);ctx.beginPath();ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);ctx.fill();}
function fillRect(x,y,w,h,color){ctx.fillStyle=(typeof color==='string'||typeof color==='object')?color:css(color);ctx.fillRect(x,y,w,h);}
function line(x1,y1,x2,y2,color,w){
  ctx.strokeStyle=css(color);ctx.lineWidth=w;ctx.lineCap='round';ctx.setLineDash([]);
  ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
}
function shapePath(p){
  const path=new Path2D();
  path.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2) path.lineTo(p[i],p[i+1]);
  path.closePath();return path;
}
function gradV(y0,y1,c0,c1){
  const g=ctx.createLinearGradient(0,y0,0,y1);
  g.addColorStop(0,css(c0));g.addColorStop(1,css(c1));return g;
}
// botão: r visual; hit opcional maior (toque preciso no iPhone)
function btn(x,y,w,h,label,action,arg,enabled,color,hit){
  buttons.push({r:{x,y,w,h},hit:hit||null,label,action,arg,layer:drawLayer,enabled});
  rr(x,y,w,h,16,enabled?color:0xFF5A5560);
  rrStroke(x,y,w,h,16,0x66000000,2);
  let size=Math.min(30,h*0.42);
  while(textW(label,size)>w-16&&size>15) size-=2;
  txt(label,x+w/2,y+h/2+size*0.36,size,enabled?0xFFFFFFFF:0xFFB9B4C4);
}
function bgGradient(top,bottom){fillRect(0,0,VW,VH,gradV(0,VH,top,bottom));}
function splats(seedOff){
  const cols=[0x55E34234,0x552B48A0,0x55F5C542,0x553E8E54,0x55EE802D,0x557A52A0];
  const r=seeded(999+seedOff);
  for(let i=0;i<26;i++){
    const x=r.next()*VW,y=r.next()*VH;
    circle(x,y,3+r.next()*9,cols[r.nextInt(cols.length)]);
    circle(x+14,y+6,2+r.next()*4,cols[r.nextInt(cols.length)]);
  }
}
// Letícia, a pintora: bonequinha adulta de avental, paleta e pincel
function drawLeticia(x,y,s,wave){
  y+=Math.sin(time*2.2)*3*s;
  const skin=0xFFF2C49B,hair=0xFF5B3A29,dress=0xFF7A52A0,apron=0xFFF6EFE3;
  line(x-12*s,y+118*s,x-16*s,y+168*s,skin,11*s);
  line(x+12*s,y+118*s,x+18*s,y+168*s,skin,11*s);
  circle(x-18*s,y+172*s,10*s,0xFFC05834);
  circle(x+20*s,y+172*s,10*s,0xFFC05834);
  ctx.fillStyle=css(dress);ctx.beginPath();
  ctx.moveTo(x-34*s,y+128*s);ctx.lineTo(x-18*s,y+38*s);
  ctx.lineTo(x+18*s,y+38*s);ctx.lineTo(x+36*s,y+128*s);ctx.closePath();ctx.fill();
  ctx.fillStyle=css(apron);ctx.beginPath();
  ctx.moveTo(x-24*s,y+122*s);ctx.lineTo(x-14*s,y+52*s);
  ctx.lineTo(x+14*s,y+52*s);ctx.lineTo(x+26*s,y+122*s);ctx.closePath();ctx.fill();
  circle(x-8*s,y+88*s,5*s,0xFFE34234);
  circle(x+10*s,y+104*s,4*s,0xFF2B48A0);
  circle(x+2*s,y+70*s,3.5*s,0xFFF5C542);
  line(x-16*s,y+48*s,x-52*s,y+82*s,skin,10*s);
  oval(x-92*s,y+62*s,58*s,42*s,0xFFB07B45);
  const pc=[0xFFE34234,0xFF2B48A0,0xFFF5C542,0xFF3E8E54,0xFFFFFFFF];
  for(let i=0;i<5;i++){
    const ang=i/5*Math.PI*1.5-2.4;
    circle(x-63*s+Math.cos(ang)*19*s,y+83*s+Math.sin(ang)*13*s,6*s,pc[i]);
  }
  const waveA=wave?Math.sin(time*6)*18*s:0;
  const hx=x+58*s,hy=y+(wave?8*s+waveA:66*s);
  line(x+16*s,y+48*s,hx,hy,skin,10*s);
  line(hx,hy,hx+26*s,hy-30*s,0xFF8A5A33,6*s);
  ctx.fillStyle=css(0xFFE34234);ctx.beginPath();
  ctx.moveTo(hx+22*s,hy-26*s);ctx.lineTo(hx+38*s,hy-46*s);
  ctx.lineTo(hx+30*s,hy-24*s);ctx.closePath();ctx.fill();
  circle(x,y,27*s,skin);
  ctx.fillStyle=css(hair);ctx.beginPath();
  ctx.ellipse(x,y-7*s,28*s,23*s,0,Math.PI,Math.PI*2);ctx.closePath();ctx.fill();
  circle(x+22*s,y-26*s,11*s,hair); // coque
  circle(x-9*s,y+2*s,3*s,0xFF2A1E2E);
  circle(x+9*s,y+2*s,3*s,0xFF2A1E2E);
  ctx.strokeStyle=css(0xFF2A1E2E);ctx.lineWidth=2.6*s;ctx.setLineDash([]);
  ctx.beginPath();ctx.ellipse(x,y+10*s,10*s,8*s,0,0.45,Math.PI-0.45);ctx.stroke();
  circle(x-17*s,y+10*s,5*s,0x66FF8FA3);
  circle(x+17*s,y+10*s,5*s,0x66FF8FA3);
}

// ---------- cena da casa ----------
function drawSurf(s,idx,interactive){
  const base=s.hasPaint?s.painted:0xFFCFC9C2;
  for(const sh of s.shapes){
    const path=shapePath(sh);
    ctx.fillStyle=css(base);ctx.fill(path);
    ctx.save();ctx.clip(path);
    const bb=s.bbox;
    if(s.hasPaint){
      for(let i=0;i<14;i++){
        const yy=bb.top+bb.height*(i+0.5)/14;
        const off=((idx*37+i*53)%40)-20;
        line(bb.left+off,yy,bb.right+off,yy-6,
             withAlpha(shade(base,i%2===0?1.07:0.93),70),7);
      }
      fillRect(bb.left,bb.top,bb.width,bb.height,gradV(bb.top,bb.bottom,0x2EFFFFFF,0x14000000));
    }else{
      for(let xx=bb.left-bb.height;xx<bb.right;xx+=26)
        line(xx,bb.bottom,xx+bb.height,bb.top,0x2A8A8178,5);
    }
    if(animSurf===s&&animT<1){
      const sweepX=bb.left+bb.width*animT;
      fillRect(bb.left,bb.top,sweepX-bb.left,bb.height,animTo);
      for(let i=0;i<14;i++){
        const yy=bb.top+bb.height*(i+0.5)/14;
        line(bb.left,yy,sweepX,yy-6,
             withAlpha(shade(animTo,i%2===0?1.07:0.93),70),7);
      }
    }
    ctx.restore();
    ctx.strokeStyle=css(0x553A2E3F);ctx.lineWidth=2.5;ctx.setLineDash([]);
    ctx.stroke(path);
  }
  if(interactive&&cur&&cur.surfs.indexOf(s)===selected&&state===S_PLAY){
    for(const sh of s.shapes){
      ctx.strokeStyle=css(0xFFFFD166);ctx.lineWidth=4.5;
      ctx.setLineDash([16,11]);ctx.lineDashOffset=-time*46;
      ctx.stroke(shapePath(sh));
    }
    ctx.setLineDash([]);
  }
  if(interactive&&s.accepted&&s.bbox.width>60&&s.bbox.height>44){
    const cx=s.bbox.right-17,cy=s.bbox.top+17;
    circle(cx,cy,15,0xFF2E9E5B);
    line(cx-7,cy,cx-2,cy+6,0xFFFFFFFF,4);
    line(cx-2,cy+6,cx+8,cy-7,0xFFFFFFFF,4);
  }
}
function drawSceneBase(idx){
  if(idx===0){
    fillRect(0,64,1050,666,gradV(64,720,0xFFF7C873,0xFFF2E3C9));
    circle(905,185,52,0xFFFFE3A3);circle(905,185,38,0xFFFFD166);
    fillRect(0,700,1050,200,0xFF9DBE7A);
    fillRect(0,700,1050,26,0xFF86A964);
  }else if(idx===9){
    fillRect(0,700,1050,200,0xFF6E7F5C);
    fillRect(0,700,1050,26,0xFF5C6E4C);
  }else if(idx===6){
    fillRect(0,64,1050,596,gradV(64,700,0xFFBFE3F2,0xFFE8F4E4));
    fillRect(0,660,1050,240,0xFFA8C686);
    fillRect(0,640,1050,42,0xFFC9A876);
  }else{
    fillRect(0,64,1050,580,0xFF8A8178);
    fillRect(0,644,1050,256,0xFFB08954);
    for(let i=0;i<9;i++) line(0,672+i*28,1050,672+i*28,0x33000000,3);
    for(let i=0;i<12;i++) line(i*95+30,644,i*95-40,900,0x22000000,3);
    fillRect(0,630,1050,16,0x33000000);
  }
}
function windowGlass(x,y,w,h,warm){
  fillRect(x,y,w,h,gradV(y,y+h,warm?0xFFFFE9B8:0xFFCFE8F5,warm?0xFFF5B95E:0xFF9FC6DE));
  line(x+w/2,y,x+w/2,y+h,0xFF6B5B4A,6);
  line(x,y+h/2,x+w,y+h/2,0xFF6B5B4A,6);
  rrStroke(x,y,w,h,4,0xFF6B5B4A,5);
}
function drawDecor(idx){
  if(idx===0||idx===9){
    const dusk=idx===9;
    if(!dusk){windowGlass(318,413,84,109,false);windowGlass(638,413,84,109,false);}
    circle(552,615,7,0xFFFFD166);
    oval(465,735,110,40,0xFFD8CDBB);
    oval(445,790,155,48,0xFFD8CDBB);
    oval(420,850,205,50,0xFFD8CDBB);
    for(let x=75;x<975;x+=46) line(x,dusk?802:737,x,dusk?878:818,0x33000000,5);
    const fc=[0xFFFF8FA3,0xFFFFD166,0xFFFFFFFF],r=seeded(42);
    for(let i=0;i<16;i++){
      const bx=(i<8?175:865)+(r.next()-0.5)*150;
      circle(bx,725+r.next()*45,6,fc[i%3]);
    }
    if(dusk){
      const sr=seeded(7);
      for(let i=0;i<30;i++) circle(30+sr.next()*990,95+sr.next()*180,2.2,0xCCFFFFFF);
      circle(120,150,26,0xFFF6EFE3);
      circle(112,142,5,0xFFD8CDBB);circle(130,160,4,0xFFD8CDBB);
      // caixilhos sobre a luz âmbar das janelas
      line(360,407,360,528,0xFF6B5B4A,6);line(312,467,408,467,0xFF6B5B4A,6);
      line(680,407,680,528,0xFF6B5B4A,6);line(632,467,728,467,0xFF6B5B4A,6);
    }
  }else if(idx===1){
    windowGlass(157,155,236,340,false);
    fillRect(712,197,206,141,0xFFF6EFE3);
    circle(770,255,34,0xFFF5C542);
    ctx.fillStyle=css(0xFF3E8E54);ctx.beginPath();
    ctx.moveTo(712,338);ctx.quadraticCurveTo(790,265,850,338);
    ctx.quadraticCurveTo(885,300,918,338);ctx.closePath();ctx.fill();
    rr(205,520,95,80,18,0x33000000);
    rr(480,520,95,80,18,0x33000000);
    line(390,480,390,685,0x33000000,5);
  }else if(idx===2){
    windowGlass(460,145,120,235,false);
    for(const x of [205,805]){line(x,270,x,310,0xFF6B5B4A,7);line(x,575,x,615,0xFF6B5B4A,7);}
    circle(478,588,20,0xFFE34234);circle(522,578,20,0xFFF5C542);circle(562,590,19,0xFFEE802D);
    line(522,560,530,545,0xFF3E8E54,5);
    line(400,665,385,770,0xFF6B5B4A,12);
    line(640,665,655,770,0xFF6B5B4A,12);
  }else if(idx===3||idx===7){
    windowGlass(155,150,220,350,false);
    rr(600,455,120,75,22,0xFFF6EFE3);
    rr(770,455,120,75,22,0xFFF6EFE3);
    line(520,745,520,790,0xFF6B5B4A,12);
    line(945,745,945,790,0xFF6B5B4A,12);
    if(idx===3){
      line(957,540,957,680,0xFF6B5B4A,9);
      circle(957,490,62,0x33FFD166);
    }else{
      rr(955,600,55,18,4,0xFF7A52A0);
      rr(960,580,45,20,4,0xFFC05834);
    }
  }else if(idx===4){
    for(let x=20;x<=1030;x+=84) line(x,84,x,644,0x2AFFFFFF,3);
    for(let y=84;y<=644;y+=70) line(20,y,1030,y,0x2AFFFFFF,3);
    ctx.fillStyle=gradV(150,400,0xFFDFF2F8,0xFFA8CBDD);
    ctx.fill(shapePath(arch(765,145,175,240)));
    line(800,360,880,200,0x88FFFFFF,14);
    line(150,565,150,520,0xFF9AA3AD,10);
    line(150,520,195,520,0xFF9AA3AD,10);
    line(200,750,185,790,0xFF6B5B4A,11);
    line(550,750,565,790,0xFF6B5B4A,11);
    circle(300,575,13,0xAAFFFFFF);circle(345,560,10,0xAAFFFFFF);circle(480,570,12,0xAAFFFFFF);
  }else if(idx===5){
    const bc=[0xFFE34234,0xFF2B48A0,0xFFF5C542,0xFF3E8E54,0xFF7A52A0,0xFFEE802D];
    for(let shelf=0;shelf<3;shelf++){
      const sy=285+shelf*130;
      line(82,sy,313,sy,0x55000000,8);
      const br=seeded(100+shelf);let bx=92;
      while(bx<285){
        const bw=16+br.next()*14,bh=72+br.next()*18;
        rr(bx,sy-bh,bw,bh,3,bc[br.nextInt(bc.length)]);
        bx+=bw+5;
      }
    }
    fillRect(575,165,310,205,0xFFF6EFE3);
    circle(810,225,30,0xFFEE802D);
    ctx.fillStyle=css(0xFF7A52A0);ctx.beginPath();
    ctx.moveTo(575,370);ctx.lineTo(680,250);ctx.lineTo(770,370);ctx.closePath();ctx.fill();
    ctx.fillStyle=css(0xFF3E8E54);ctx.beginPath();
    ctx.moveTo(700,370);ctx.lineTo(800,275);ctx.lineTo(885,370);ctx.closePath();ctx.fill();
    line(455,565,430,430,0xFF8A5A33,9);
    line(520,565,545,430,0xFF8A5A33,9);
    rr(438,420,102,100,6,0xFFFFFFFF);
    circle(490,465,22,0xFFF5C542);
    ctx.fillStyle=css(0xFF2B48A0);ctx.beginPath();
    ctx.moveTo(438,520);ctx.quadraticCurveTo(490,480,540,520);ctx.closePath();ctx.fill();
    for(let i=0;i<4;i++) rr(700+i*42,528,32,37,5,bc[i]);
    line(955,420,955,620,0xFF6B5B4A,9);
    circle(955,375,55,0x33FFD166);
  }else if(idx===6){
    windowGlass(665,175,170,220,false);
    circle(525,470,7,0xFFFFD166);
    line(175,500,157,430,0xFF6B5B4A,6);
    line(440,500,455,430,0xFF6B5B4A,6);
    for(let x=45;x<1020;x+=48) line(x,802,x,878,0x33000000,5);
    circle(130,150,34,0xFFFFD166);
    oval(300,120,130,45,0xEEFFFFFF);
    oval(345,100,100,50,0xEEFFFFFF);
  }else if(idx===8){
    fillRect(305,190,100,135,0xFFF6EFE3);
    circle(355,240,24,0xFFEE802D);
    fillRect(470,155,100,135,0xFFF6EFE3);
    ctx.fillStyle=css(0xFF2B48A0);ctx.beginPath();
    ctx.moveTo(485,275);ctx.lineTo(520,200);ctx.lineTo(555,275);ctx.closePath();ctx.fill();
    circle(205,520,7,0xFFFFD166);
    for(let i=0;i<7;i++){
      const bx=470+i*78,by=700-i*43;
      line(bx,by,bx,by+78,0x44000000,7);
    }
    circle(352,437,46,0x33FFD166);
    circle(742,252,46,0x33FFD166);
  }
}
function drawScene(phase,idx,interactive){
  drawSceneBase(idx);
  phase.surfs.forEach((s,i)=>drawSurf(s,i,interactive));
  drawDecor(idx);
}
function drawParticles(){
  for(const pt of particles)
    fillRect(pt.x-pt.size/2,pt.y-pt.size/2,pt.size,pt.size,
             withAlpha(pt.color,Math.min(255,Math.round(pt.life*300))));
}

// ---------- telas ----------
function drawStars(cx,cy,s,n){
  for(let i=0;i<3;i++){
    const x=cx+(i-1)*s*2.4,star=new Path2D();
    for(let k=0;k<10;k++){
      const a=-Math.PI/2+k*Math.PI/5,rad=(k%2===0)?s:s*0.45;
      const px=x+Math.cos(a)*rad,py=cy+Math.sin(a)*rad;
      if(k===0)star.moveTo(px,py);else star.lineTo(px,py);
    }
    star.closePath();
    ctx.fillStyle=css(i<n?0xFFFFD166:0xFF5A5560);ctx.fill(star);
  }
}
// casinha colorida para menu/galeria/final; colors null = cinza "antes"
function drawHouseMini(x,y,w,h,colors,dusk){
  const wall=colors?colors[0]:0xFFB9B2A8, roof=colors?colors[1]:0xFF8A8178,
        door=colors?colors[2]:0xFF9A938A, win=colors?colors[3]:0xFFA8A29A,
        fence=colors?colors[4]:0xFF9A938A, bush=colors?colors[5]:0xFF8A9484;
  const hx=x+w*0.22,hw=w*0.56,hy=y+h*0.34,hh=h*0.46;
  fillRect(x,y,w,h,gradV(y,y+h,dusk?0xFFA85758:0xFFF7C873,dusk?0xFFF2A65E:0xFFF2E3C9));
  circle(x+w*0.85,y+h*0.16,h*0.07,dusk?0xFFF6EFE3:0xFFFFD166);
  fillRect(x,y+h*0.8,w,h*0.2,dusk?0xFF5C6E4C:0xFF9DBE7A);
  fillRect(hx,hy,hw,hh,wall);
  ctx.fillStyle=css(roof);ctx.beginPath();
  ctx.moveTo(hx-w*0.06,hy);ctx.lineTo(hx+hw/2,y+h*0.1);
  ctx.lineTo(hx+hw+w*0.06,hy);ctx.lineTo(hx+hw-w*0.02,hy);
  ctx.lineTo(hx+hw/2,y+h*0.2);ctx.lineTo(hx+w*0.02,hy);
  ctx.closePath();ctx.fill();
  ctx.fillStyle=css(door);
  ctx.fill(shapePath(arch(hx+hw*0.42,hy+hh*0.42,hw*0.18,hh*0.58)));
  fillRect(hx+hw*0.1,hy+hh*0.22,hw*0.2,hh*0.33,win);
  fillRect(hx+hw*0.7,hy+hh*0.22,hw*0.2,hh*0.33,win);
  fillRect(x+w*0.04,y+h*0.86,w*0.92,h*0.09,fence);
  oval(x+w*0.06,y+h*0.72,w*0.2,h*0.16,bush);
  oval(x+w*0.74,y+h*0.72,w*0.2,h*0.16,bush);
}
function galleryColors(){
  const srcPhase=[0,0,9,9,6,6],srcSurf=[0,1,5,4,6,4],cols=[];
  for(let i=0;i<6;i++)
    cols.push(stars[srcPhase[i]]>0?makePhase(srcPhase[i]).surfs[srcSurf[i]].target:0xFFB9B2A8);
  return cols;
}
const isStandalone=window.navigator.standalone===true||
  (window.matchMedia&&window.matchMedia('(display-mode: fullscreen)').matches)||
  (window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches);

function drawMenu(){
  bgGradient(0xFF3B2A4A,0xFF241A30);
  splats(1);
  drawHouseMini(830,120,690,560,galleryColors(),false);
  rrStroke(830,120,690,560,18,0xFFD8CDBB,4);
  txt('A casa vai ganhando cor a cada encomenda',1175,725,27,0xFFD8CDBB);
  drawLeticia(215,300,1.55,true);
  txtL('Letícia',360,215,118,0xFFFFD166);
  txtL('A Casa das Cores',365,290,48,0xFFF6EFE3);
  wrap('Restaure uma casa sem cor: observe a amostra do cliente, misture as gotas de pigmento e acerte a tonalidade de cada superfície.',
       368,340,430,25,0xFFD8CDBB,34);
  const bx=120,bw=560;
  btn(bx,520,bw,72,'🎨  Jogar',A_PLAY,0,true,0xFF2E9E5B);
  btn(bx,606,272,66,'🏠 Encomendas',A_LEVELS,0,true,0xFF7A52A0);
  btn(bx+288,606,272,66,'🖼 Galeria',A_GALLERY,0,true,0xFF2B6CB0);
  btn(bx,686,272,66,'❓ Como jogar',A_HOW,0,true,0xFFB7791F);
  btn(bx+288,686,272,66,soundOn?'🔊 Som: ligado':'🔇 Som: desligado',A_SOUND,0,true,0xFF4A4458);
  let done=0,st=0;
  for(let i=0;i<10;i++){if(stars[i]>0)done++;st+=stars[i];}
  txtL('Encomendas concluídas: '+done+'/10   ★ '+st+'/30',bx,805,28,0xFFD8CDBB);
  if(!isStandalone)
    txt('iPhone: toque em Compartilhar → Adicionar à Tela de Início para jogar em tela cheia e offline',
        800,868,24,0xFFB9A8CC);
}
function drawHow(){
  bgGradient(0xFF3B2A4A,0xFF241A30);
  splats(2);
  txt('Como jogar',VW/2,92,58,0xFFFFD166);
  const rows=[
    ['🎯 Objetivo','Cada encomenda pede cores para as superfícies da casa. Toque numa superfície para ver a amostra do cliente.'],
    ['💧 Misturar','Adicione gotas de pigmento ao balde com + e −. A prévia mostra a mistura em tempo real. Misturar é grátis: só gasta tinta ao pintar.'],
    ['🖌 Pintar','Quando o medidor frio→quente estiver quente, toque em Pintar. Perfeito, ótimo e bom aprovam a superfície; longe, repinte.'],
    ['🎨 Teoria das cores','Vermelho+amarelo=laranja, azul+amarelo=verde acinzentado, azul+vermelho=violeta. Branco pasteliza, preto escurece, e cores complementares se neutralizam (acinzentam).'],
    ['🪣 Orçamento','Cada encomenda tem um limite de gotas. Economizar rende pontos; se a tinta acabar, desfaça a última pintura ou reinicie.'],
    ['💡 Ajudas','Conta-gotas copia a mistura de uma superfície já pintada. Desfazer devolve as gotas. Nas encomendas finais, dicas custam 150 pontos.'],
    ['⭐ Estrelas','Precisão, economia e tempo contam. Três estrelas pedem tons quase perfeitos e nenhuma dica paga.'],
  ];
  let y=160;
  for(const r of rows){
    txtL(r[0],90,y,28,0xFFFFD166);
    wrap(r[1],445,y,1030,25,0xFFF6EFE3,33);
    y+=92;
  }
  const exLabel=['Azul + Amarelo','Vermelho + Branco','Azul + Preto'];
  const exRecipe=[[0,1,1,0,0,0,0,0,0],[1,0,0,2,0,0,0,0,0],[0,2,0,0,1,0,0,0,0]];
  let ex=90;
  for(let i=0;i<3;i++){
    rr(ex,795,70,60,12,mixColor(exRecipe[i]));
    rrStroke(ex,795,70,60,12,0xFFD8CDBB,3);
    txtL(exLabel[i],ex+84,833,26,0xFFF6EFE3);
    ex+=470;
  }
  btn(1330,780,190,70,'← Voltar',A_MENU,0,true,0xFF4A4458);
}
function drawLevels(){
  bgGradient(0xFF3B2A4A,0xFF241A30);
  splats(3);
  txt('Encomendas da Letícia',VW/2,88,56,0xFFFFD166);
  txt('10 cômodos para devolver a cor à casa',VW/2,132,28,0xFFD8CDBB);
  for(let i=0;i<10;i++){
    const col=i%5,row=Math.floor(i/5);
    const x=60+col*300,y=175+row*300;
    const locked=i>unlocked;
    rr(x,y,275,265,20,locked?0xFF3A3444:0xFFF6EFE3);
    const phase=makePhase(i);
    const n=Math.min(5,phase.surfs.length);
    for(let k=0;k<n;k++){
      const cx0=x+18+k*((275-36)/n);
      rr(cx0,y+18,(275-36)/n-6,56,10,locked?0xFF5A5560:phase.surfs[k].target);
    }
    let nameSize=27;
    while(textW((i+1)+'. '+phase.name,nameSize)>255&&nameSize>17) nameSize-=2;
    txt((i+1)+'. '+phase.name,x+137.5,y+122,nameSize,locked?0xFF9A93A8:0xFF3B2A4A);
    if(locked){
      txt('🔒',x+137.5,y+195,52,0xFF9A93A8);
      txt('Conclua a anterior',x+137.5,y+238,23,0xFF9A93A8);
    }else{
      drawStars(x+137.5,y+172,24,stars[i]);
      txt(bestScore[i]>0?'Recorde: '+bestScore[i]+' pts':'Ainda não pintada',
          x+137.5,y+228,24,0xFF6B5B4A);
      buttons.push({r:{x,y,w:275,h:265},hit:null,label:'',action:A_LEVEL,arg:i,layer:drawLayer,enabled:true});
    }
  }
  btn(60,800,240,68,'← Menu',A_MENU,0,true,0xFF4A4458);
}
function drawGallery(){
  bgGradient(0xFF3B2A4A,0xFF241A30);
  splats(4);
  txt('Galeria — Antes e Depois',VW/2,88,54,0xFFFFD166);
  drawHouseMini(90,140,660,470,null,false);
  rrStroke(90,140,660,470,18,0xFFD8CDBB,4);
  txt('ANTES',420,665,34,0xFFD8CDBB);
  drawHouseMini(850,140,660,470,galleryColors(),false);
  rrStroke(850,140,660,470,18,0xFFFFD166,4);
  txt('DEPOIS — pintado por Letícia',1180,665,34,0xFFFFD166);
  for(let i=0;i<10;i++){
    const x=310+i*128,phase=makePhase(i);
    for(let k=0;k<3;k++)
      rr(x+k*40,705,34,43,8,stars[i]>0?phase.surfs[k].target:0xFF5A5560);
    txt(String(i+1),x+57,785,24,0xFFD8CDBB);
    if(stars[i]>0) drawStars(x+57,815,11,stars[i]);
  }
  btn(60,820,240,65,'← Menu',A_MENU,0,true,0xFF4A4458);
}
function drawIntro(){
  drawPlay();
  drawLayer=1;
  fillRect(0,0,VW,VH,0xAA1A1224);
  rr(300,130,1000,640,26,0xFFF6EFE3);
  rrStroke(300,130,1000,640,26,0xFFFFD166,5);
  txt('Encomenda '+(phaseIdx+1)+' de 10',800,205,30,0xFFB7791F);
  txt(cur.name,800,268,54,0xFF3B2A4A);
  txt(cur.client,800,315,28,0xFF6B5B4A);
  wrap('“'+cur.request+'”',380,375,840,30,0xFF3B2A4A,40);
  let px=800-countAvail()*52;
  for(let i=0;i<9;i++){
    if(!cur.avail[i]) continue;
    circle(px+26,545,24,rgb(PIG_RGB[i][0],PIG_RGB[i][1],PIG_RGB[i][2]));
    circleStroke(px+26,545,24,0xFF6B5B4A,3);
    px+=104;
  }
  txt('Orçamento: '+cur.budget+' gotas  •  '+cur.surfs.length+' superfícies'
      +(cur.autoHint?'  •  dicas gratuitas':'  •  dicas custam 150 pts')
      +(cur.meterExact?'':'  •  medidor sem %'),820,615,25,0xFF6B5B4A);
  drawLeticia(355,605,0.5,false);
  btn(620,655,460,80,'🎨 Começar a pintar',A_START,0,true,0xFF2E9E5B);
  drawLayer=0;
}

function drawTopBar(){
  fillRect(0,0,VW,64,0xFF2A1E2E);
  txtL((phaseIdx+1)+'. '+cur.name,22,42,27,0xFFFFD166);
  txt('Superfícies aprovadas: '+acceptedCount()+'/'+cur.surfs.length,665,42,25,0xFFF6EFE3);
  circle(920,30,13,budgetLeft>8?0xFF4FC3F7:0xFFE34234);
  txtL(budgetLeft+' gotas',942,42,25,budgetLeft>8?0xFFF6EFE3:0xFFFF8FA3);
  txtL('★ '+currentScore()+' pts',1120,42,25,0xFFF6EFE3);
  const mm=Math.floor(elapsed/60),ss=Math.floor(elapsed%60);
  txtL(mm+':'+String(ss).padStart(2,'0'),1340,42,25,0xFFD8CDBB);
  btn(1445,8,140,48,'⏸ Pausa',A_PAUSE,0,state===S_PLAY,0xFF4A4458,
      {x:1435,y:0,w:165,h:64});
}
function drawPanel(){
  const x0=1062,w=522;
  fillRect(1050,64,VW-1050,VH-64,0xFF4A3428);
  for(let i=0;i<7;i++) line(1050+i*82,64,1050+i*82,VH,0x33000000,4);
  rr(x0-4,74,w+8,818,18,0xFFF6EFE3);
  const sel=cur.surfs[selected];
  txt('Atelier da Letícia',x0+w/2,108,30,0xFF3B2A4A);
  txtL('Superfície: '+sel.name,x0+18,140,27,0xFF3B2A4A);
  txtL('Cor pedida: '+sel.colorName,x0+18,170,25,0xFF6B5B4A);
  rr(x0+18,182,150,68,14,sel.target);
  rrStroke(x0+18,182,150,68,14,0xFF6B5B4A,3);
  txt('Amostra',x0+93,274,21,0xFF6B5B4A);
  const tot=bucketTotal();
  if(tot>0) rr(x0+196,182,150,68,14,mixColor(bucket));
  else{
    rr(x0+196,182,150,68,14,0xFFE8E2D6);
    txt('balde vazio',x0+271,224,24,0xFF9A93A8);
  }
  rrStroke(x0+196,182,150,68,14,0xFF6B5B4A,3);
  txt('Mistura ('+tot+')',x0+271,274,21,0xFF6B5B4A);
  if(tot>0){
    const dist=colorDist(mixColor(bucket),sel.target);
    if(cur.meterExact){
      txt(similarity(dist)+'%',x0+435,232,52,
          dist<=cur.perfect?0xFF2E9E5B:dist<=cur.accept?0xFFB7791F:0xFFC0392B);
      txt('semelhança',x0+435,262,22,0xFF6B5B4A);
    }else{
      txt(dist<=cur.perfect?'🔥':dist<=cur.accept?'🌡':'❄',x0+435,236,46,0xFF3B2A4A);
      txt(dist<=cur.perfect?'fervendo!':dist<=cur.accept?'quente':'frio',x0+435,264,24,0xFF6B5B4A);
    }
    const mx0=x0+18,mw=w-36;
    const g=ctx.createLinearGradient(mx0,0,mx0+mw,0);
    [0xFF2B6CB0,0xFF4FC3F7,0xFFF5C542,0xFFEE802D,0xFFE34234]
      .forEach((c,i)=>g.addColorStop(i/4,css(c)));
    rr(mx0,288,mw,24,12,g);
    const frac=Math.max(0,Math.min(1,1-dist/130));
    const mx=mx0+mw*frac;
    ctx.fillStyle=css(0xFF3B2A4A);ctx.beginPath();
    ctx.moveTo(mx-11,282);ctx.lineTo(mx+11,282);ctx.lineTo(mx,298);ctx.closePath();ctx.fill();
    line(mx,288,mx,312,0xFF3B2A4A,4);
    txtL('frio',mx0,334,20,0xFF6B5B4A);
    txtR('quente',mx0+mw,334,20,0xFF6B5B4A);
  }else{
    txt('—',x0+435,232,48,0xFF9A93A8);
    txt('misture para comparar',x0+w/2,316,24,0xFF9A93A8);
  }
  let hintLine;
  if(messageT>0&&message.length>0) hintLine=message;
  else if(revealedHint) hintLine='💡 '+revealedHint;
  else if(cur.autoHint&&tot>0) hintLine='💡 '+hintFor(mixColor(bucket),sel.target);
  else hintLine='💡 '+cur.tip;
  wrap(hintLine,x0+18,362,w-36,23,0xFF5B4A6B,29);
  // pigmentos (2 colunas quando há muitos); áreas de toque ampliadas
  const n=countAvail(),cols=n>=7?2:1,rows=Math.ceil(n/cols);
  const py=428,rowH=Math.min(56,(706-py)/Math.max(1,rows)),cellW=w/cols;
  let cellIdx=0;
  for(let i=0;i<9;i++){
    if(!cur.avail[i]) continue;
    const cx0=x0+(cellIdx%cols)*cellW;
    const ry=py+Math.floor(cellIdx/cols)*rowH;
    cellIdx++;
    const pigColor=rgb(PIG_RGB[i][0],PIG_RGB[i][1],PIG_RGB[i][2]);
    if(cols===1){
      circle(cx0+40,ry+rowH/2,Math.min(19,rowH*0.38),pigColor);
      circleStroke(cx0+40,ry+rowH/2,Math.min(19,rowH*0.38),0xFF6B5B4A,2.5);
      txtL(PIG_NAME[i],cx0+72,ry+rowH/2+9,26,0xFF3B2A4A);
      btn(cx0+268,ry+3,62,rowH-6,'−',A_MINUS,i,bucket[i]>0,0xFF8A8178,
          {x:cx0+240,y:ry,w:120,h:rowH});
      txt(String(bucket[i]),cx0+372,ry+rowH/2+11,32,0xFF3B2A4A);
      for(let d=0;d<Math.min(bucket[i],6);d++)
        circle(cx0+402+d*13,ry+rowH/2,5,pigColor);
      btn(cx0+452,ry+3,62,rowH-6,'+',A_PLUS,i,true,0xFF2E9E5B,
          {x:cx0+420,y:ry,w:102,h:rowH});
    }else{
      circle(cx0+24,ry+rowH/2,15,pigColor);
      circleStroke(cx0+24,ry+rowH/2,15,0xFF6B5B4A,2.5);
      txtL(PIG_NAME[i],cx0+44,ry+rowH/2+7,19,0xFF3B2A4A);
      btn(cx0+148,ry+5,42,rowH-10,'−',A_MINUS,i,bucket[i]>0,0xFF8A8178,
          {x:cx0+132,y:ry,w:72,h:rowH});
      txt(String(bucket[i]),cx0+204,ry+rowH/2+10,30,0xFF3B2A4A);
      btn(cx0+218,ry+5,42,rowH-10,'+',A_PLUS,i,true,0xFF2E9E5B,
          {x:cx0+204,y:ry,w:57,h:rowH});
    }
  }
  btn(x0+14,712,238,70,'🖌 Pintar',A_PAINT,0,tot>0&&!animSurf,0xFFE34234);
  btn(x0+260,712,104,70,'Limpar',A_CLEAR,0,tot>0,0xFF8A8178);
  btn(x0+372,712,142,70,'💧 Conta-gotas',A_DROPPER,0,true,dropperMode?0xFF2B6CB0:0xFF4A4458);
  btn(x0+14,794,154,68,'↩ Desfazer',A_UNDO,0,undoStack.length>0,0xFF4A4458);
  btn(x0+180,794,154,68,cur.autoHint?'💡 Dica':'💡 Dica (-150)',A_HINT,0,true,0xFFB7791F);
  btn(x0+346,794,168,68,'✓ Entregar',A_DELIVER,0,allAccepted(),0xFF2E9E5B);
}
function drawPlay(){
  drawScene(cur,phaseIdx,true);
  drawPanel();
  drawTopBar();
  if(animSurf&&animT<1){
    const bx=animSurf.bbox.left+animSurf.bbox.width*animT;
    const by=animSurf.bbox.cy+Math.sin(animT*22)*26;
    line(bx,by,bx+44,by-66,0xFF8A5A33,13);
    ctx.fillStyle=css(animTo);ctx.beginPath();
    ctx.moveTo(bx-13,by+8);ctx.lineTo(bx+15,by-12);
    ctx.lineTo(bx+30,by-34);ctx.lineTo(bx+2,by-14);ctx.closePath();ctx.fill();
    circle(bx,by+12,8,animTo);
  }
  drawParticles();
}
function overlayCard(w,h){
  drawLayer=1;
  fillRect(0,0,VW,VH,0xAA1A1224);
  rr(VW/2-w/2,VH/2-h/2,w,h,26,0xFFF6EFE3);
  rrStroke(VW/2-w/2,VH/2-h/2,w,h,26,0xFFFFD166,5);
}
function drawPause(){
  drawPlay();
  overlayCard(620,600);
  txt('Pausa no atelier',VW/2,265,48,0xFF3B2A4A);
  btn(560,330,580,75,'▶ Continuar',A_RESUME,0,true,0xFF2E9E5B);
  btn(560,420,580,75,'↻ Reiniciar encomenda',A_RESTART,0,true,0xFFB7791F);
  btn(560,510,285,75,'🏠 Encomendas',A_LEVELS,0,true,0xFF7A52A0);
  btn(860,510,280,75,soundOn?'🔊 Som ligado':'🔇 Som desligado',A_SOUND,0,true,0xFF4A4458);
  btn(560,600,580,75,'Menu principal',A_MENU,0,true,0xFF4A4458);
  drawLayer=0;
}
function drawWin(){
  drawPlay();
  overlayCard(760,660);
  txt('Encomenda entregue! 🎉',VW/2,215,50,0xFF3B2A4A);
  txt(cur.name,VW/2,262,32,0xFF6B5B4A);
  const pop=1+Math.sin(Math.min(1,time)*Math.PI)*0.1;
  drawStars(VW/2,335,42*pop,winStars);
  drawLeticia(VW/2-285,430,0.6,true);
  const tx=VW/2-110;
  txtL('Precisão média: '+similarity(winAvgDist)+'%',tx,445,27,0xFF3B2A4A);
  txtL('Economia de tinta: +'+winEconomy+' pts',tx,490,27,0xFF3B2A4A);
  txtL('Bônus de tempo: +'+winTimeBonus+' pts',tx,535,27,0xFF3B2A4A);
  if(winHintPenalty>0) txtL('Dicas: −'+winHintPenalty+' pts',tx,580,27,0xFFC0392B);
  txtL('Total: '+winScore+' pts',tx,640,38,0xFF2E9E5B);
  btn(560,680,340,78,phaseIdx<9?'Próxima encomenda →':'Ver a casa pronta 🌇',
      A_NEXT,0,true,0xFF2E9E5B);
  btn(915,680,225,78,'🏠 Lista',A_LEVELS,0,true,0xFF7A52A0);
  drawParticles();
  drawLayer=0;
}
function drawFail(){
  drawPlay();
  overlayCard(700,520);
  txt('A tinta acabou! 🪣',VW/2,300,50,0xFF3B2A4A);
  wrap('O orçamento de gotas terminou antes de aprovar todas as superfícies. Desfaça a última pintura para recuperar gotas ou reinicie a encomenda.',
       VW/2-300,360,600,29,0xFF6B5B4A,39);
  btn(540,510,520,78,'↩ Desfazer última pintura',A_UNDO,0,undoStack.length>0,0xFF2B6CB0);
  btn(540,602,260,76,'↻ Reiniciar',A_RESTART,0,true,0xFFB7791F);
  btn(815,602,245,76,'🏠 Lista',A_LEVELS,0,true,0xFF7A52A0);
  drawLayer=0;
}
function drawFinal(){
  bgGradient(0xFF3B2A4A,0xFF241A30);
  splats(5);
  const last=makePhase(9);
  for(const s of last.surfs){s.painted=s.target;s.hasPaint=true;s.accepted=true;}
  const savedCur=cur;cur=last;
  drawScene(last,9,false);
  cur=savedCur;
  rr(1075,90,490,720,24,0xF2F6EFE3);
  txt('A casa está pronta! 🌇',1320,175,36,0xFF3B2A4A);
  let st=0,total=0;
  for(let i=0;i<10;i++){st+=stars[i];total+=bestScore[i];}
  drawStars(1320,245,34,st>=27?3:st>=18?2:1);
  txt('★ '+st+'/30  •  '+total+' pts',1320,315,25,0xFF6B5B4A);
  wrap('Dez encomendas, centenas de gotas e um olho de artista: a casa sem cor virou a Casa das Cores.',
       1125,370,390,27,0xFF3B2A4A,36);
  drawLeticia(1200,560,0.72,true);
  txtL('Para Letícia,',1300,575,31,0xFF3B2A4A);
  wrap('que enxerga poesia em cada tonalidade. Que a vida te devolva em cores tudo o que você pinta no mundo.',
       1300,610,235,23,0xFF6B5B4A,28);
  txt('— Pintado por Letícia 🎨',1320,788,29,0xFF7A52A0);
  btn(90,800,290,68,'🏠 Encomendas',A_LEVELS,0,true,0xFF7A52A0);
  btn(395,800,245,68,'Menu',A_MENU,0,true,0xFF4A4458);
  drawParticles();
}
function draw(){
  ctx.fillStyle=css(0xFF241A30);
  ctx.fillRect(0,0,cssW,cssH);
  ctx.save();
  ctx.translate(offX,offY);
  ctx.scale(scale,scale);
  // recorta para a área do jogo (letterbox limpo)
  ctx.beginPath();ctx.rect(0,0,VW,VH);ctx.clip();
  buttons=[];drawLayer=0;
  switch(state){
    case S_MENU:drawMenu();break;
    case S_HOW:drawHow();break;
    case S_LEVELS:drawLevels();break;
    case S_GALLERY:drawGallery();break;
    case S_INTRO:drawIntro();break;
    case S_PLAY:drawPlay();break;
    case S_PAUSE:drawPause();break;
    case S_WIN:drawWin();break;
    case S_FAIL:drawFail();break;
    case S_FINAL:drawFinal();break;
  }
  ctx.restore();
}

// ---------- atualização ----------
function update(dt){
  if(state===S_PLAY) elapsed+=dt;
  if(messageT>0) messageT-=dt;
  if(animSurf&&animT<1){
    animT+=dt/0.8;
    if(animT>=1){
      animT=1;
      const done=animSurf;animSurf=null;
      if(pendingMsg){setMessage(pendingMsg);pendingMsg=null;}
      if(pendingKind===1){sPerfect();sparkle(done);}
      else if(pendingKind===2)sGood();
      else if(pendingKind===3)sOk();
      else if(pendingKind===4)sFar();
      pendingKind=0;
      if(allAccepted()) setMessage('Todas as superfícies aprovadas! Toque em Entregar 🎉');
      else if(budgetLeft<=0) state=S_FAIL;
    }
  }
  for(let i=particles.length-1;i>=0;i--){
    const pt=particles[i];
    pt.life-=dt;pt.x+=pt.vx*dt;pt.y+=pt.vy*dt;pt.vy+=260*dt;
    if(pt.life<=0) particles.splice(i,1);
  }
  if(soundOn&&audioCtx&&(state===S_MENU||state===S_PLAY||state===S_INTRO||state===S_FINAL)){
    musicT-=dt;
    if(musicT<=0){
      musicT=2.7;
      const notes=[261.6,329.6,392,440,523.3,440,392,329.6];
      beep([notes[musicStep%notes.length]],0.55,0.045);
      musicStep++;
    }
  }
}
let lastTs=0;
function frame(ts){
  requestAnimationFrame(frame);
  if(!lastTs) lastTs=ts;
  let dt=(ts-lastTs)/1000;lastTs=ts;
  if(dt>0.05)dt=0.05; if(dt<0)dt=0;
  time+=dt;
  update(dt);
  draw();
}
requestAnimationFrame(frame);

// ---------- entrada: toque/mouse (com repetição ao segurar +/−) ----------
let repeatTimer=null,repeatInterval=null;
function stopRepeat(){
  if(repeatTimer){clearTimeout(repeatTimer);repeatTimer=null;}
  if(repeatInterval){clearInterval(repeatInterval);repeatInterval=null;}
}
canvas.addEventListener('pointerdown',e=>{
  e.preventDefault();
  ensureAudio();
  const x=(e.clientX-offX)/scale,y=(e.clientY-offY)/scale;
  const hit=tapAt(x,y);
  stopRepeat();
  if(hit&&(hit.action===A_PLUS||hit.action===A_MINUS)){
    const action=hit.action,arg=hit.arg;
    repeatTimer=setTimeout(()=>{
      repeatInterval=setInterval(()=>handleAction(action,arg),130);
    },420);
  }
});
['pointerup','pointercancel','pointerleave'].forEach(ev=>
  canvas.addEventListener(ev,stopRepeat));
canvas.addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
document.addEventListener('gesturestart',e=>e.preventDefault());

// teclado opcional (PC): setas trocam superfície, 1–9 gotas, Enter pinta
window.addEventListener('keydown',e=>{
  ensureAudio();
  const k=e.key;
  if(k==='Escape'||k==='p'||k==='P'){
    if(state===S_PLAY) handleAction(A_PAUSE,0);
    else if(state===S_PAUSE) handleAction(A_RESUME,0);
    else if(state!==S_MENU) handleAction(A_MENU,0);
    return;
  }
  if(state===S_MENU&&(k==='Enter'||k===' ')){handleAction(A_PLAY,0);return;}
  if(state===S_INTRO&&(k==='Enter'||k===' ')){handleAction(A_START,0);return;}
  if(state!==S_PLAY) return;
  if(k==='ArrowRight'||k==='Tab'){e.preventDefault();selected=(selected+1)%cur.surfs.length;revealedHint=null;sClick();}
  else if(k==='ArrowLeft'){selected=(selected-1+cur.surfs.length)%cur.surfs.length;revealedHint=null;sClick();}
  else if(k>='1'&&k<='9'){
    const pig=parseInt(k,10)-1;
    if(cur.avail[pig]){if(e.shiftKey)removeDrop(pig);else addDrop(pig);}
  }
  else if(k==='Enter') paint();
  else if(k==='h'||k==='H') useHint();
  else if(k==='u'||k==='U') undo();
  else if(k==='d'||k==='D') handleAction(A_DROPPER,0);
  else if(k==='c'||k==='C') handleAction(A_CLEAR,0);
});

// ---------- PWA: offline ----------
if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  });
}
// gancho de teste automatizado (não altera o jogo)
window.__leticia={get state(){return state;},get cur(){return cur;},
  get bucket(){return bucket;},get budgetLeft(){return budgetLeft;},
  get selected(){return selected;},get unlocked(){return unlocked;},
  get stars(){return stars;},get bestScore(){return bestScore;},
  startPhase,tapAt,handleAction,mixColor,colorDist,similarity,makePhase,
  setBucket(b){bucket=b.slice();},select(i){selected=i;},
  S:{S_MENU,S_HOW,S_LEVELS,S_GALLERY,S_INTRO,S_PLAY,S_PAUSE,S_WIN,S_FAIL,S_FINAL},
  A:{A_PLAY,A_LEVELS,A_HOW,A_GALLERY,A_SOUND,A_MENU,A_LEVEL,A_START,A_PAUSE,A_RESUME,
     A_RESTART,A_PLUS,A_MINUS,A_PAINT,A_CLEAR,A_DROPPER,A_UNDO,A_HINT,A_DELIVER,A_NEXT}};
