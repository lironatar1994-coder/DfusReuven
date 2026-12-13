/* Review-only palette application inside a static copy of the current homepage. */
(async () => {
  const [paletteResponse,homeResponse,iconsResponse]=await Promise.all([fetch('assets/brand-20261013/palettes.json'),fetch('index.html'),fetch('assets/js/icons.js')]);
  if(!paletteResponse.ok||!homeResponse.ok||!iconsResponse.ok)throw Error('לא ניתן לטעון את התצוגה');
  const {palettes}=await paletteResponse.json();let home=await homeResponse.text();const icons=await iconsResponse.text();
  const sprite=icons.match(/`([\s\S]*?)`/)?.[1]||'';
  home=home.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<div class="environment-note">[\s\S]*?<\/div>/,'');
  home=home.replaceAll('src="logo-r.png"','src="assets/brand-20261013/logo-ink-teal.png"');
  home=home.replace('<body>','<body>'+sprite);
  // Contact/share controls are not active in this visual review.
  home=home.replace(/<a\b[^>]*class="fab"[\s\S]*?<\/a>/g,'').replace(/<button\b[^>]*class="a11y-btn"[\s\S]*?<\/button>/g,'').replace(/<div class="overlay[\s\S]*?(?=<main id="main">)/,'');
  const names={ink:'דיו',primary:'פעולה',canvas:'רקע',accent:'נגיעה'};
  document.getElementById('choices').innerHTML=palettes.map((palette,i)=>`<button class="choice" data-palette="${palette.id}" aria-pressed="${i===0}"><span class="choice-title">${palette.name}${i===0?'<span class="recommend">מומלץ</span>':''}</span><p>${palette.description}</p><span class="swatches">${Object.values(palette.colors).map(color=>`<span style="background:${color}"></span>`).join('')}</span><span class="codes">${Object.entries(palette.colors).map(([name,color])=>`<span>${names[name]}<b dir="ltr">${color}</b></span>`).join('')}</span></button>`).join('');
  const accents={'ink-teal':{deep:'#AF482D',tint:'#F8E9E2',tintPrimary:'#E7F2EF'},'cobalt-print':{deep:'#B0286B',tint:'#FBEAF2',tintPrimary:'#EDF1FC'},'forest-paper':{deep:'#915132',tint:'#F6E8DD',tintPrimary:'#E7F0EB'}};
  const onLoad=()=>{document.getElementById('status').textContent='תצוגה על העיצוב הקיים';};
  const frame=document.getElementById('site-preview');frame.addEventListener('load',onLoad);
  function apply(id){
    const palette=palettes.find(p=>p.id===id);const c=palette.colors,a=accents[id];
    const style=`:root{--ink:${c.ink};--ink-2:${c.ink};--ink-soft:#536875;--page:${c.canvas};--white:#FFFFFF;--mist:${a.tintPrimary};--mist-2:#E1E7E4;--line:#DBE3DE;--primary:${c.primary};--primary-hover:${c.ink};--primary-strong:${c.primary};--primary-ink:${c.primary};--on-primary:#FFFFFF;--primary-tint:${a.tintPrimary};--primary-tint-2:${a.tintPrimary};--primary-border:${c.primary};--accent:${c.accent};--accent-deep:${a.deep};--accent-hover:${c.ink};--on-accent:#FFFFFF;--accent-tint:${a.tint};--accent-ink:${a.deep};--highlight:${c.accent};--highlight-tint:${a.tint};--highlight-ink:${c.ink};--sale:${a.deep};--sale-soft:${c.accent};--sale-tint:${a.tint};--on-photo:#FFFFFF;--star:${c.accent}}.brand img{width:200px;height:auto;max-height:54px;object-fit:contain}.brand__name{display:none}.footer__brand img{width:235px}.footer__brand strong{display:none}.footer__brand span{background:none}.announce__side{color:white}.news__form{color:${c.ink}}.news__form input{color:${c.ink}}.news__form:focus-within{outline:3px solid white}@media(max-width:767px){.brand img{width:175px;max-height:48px}}`;
    frame.srcdoc=home.replace('</head>',`<style>${style}</style></head>`);
    document.getElementById('palette-title').textContent=palette.name;
    document.querySelectorAll('[data-palette]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.palette===id)));
  }
  document.getElementById('choices').addEventListener('click',event=>{const button=event.target.closest('[data-palette]');if(button)apply(button.dataset.palette);});
  document.querySelectorAll('[data-device]').forEach(button=>button.addEventListener('click',()=>{document.getElementById('screen').classList.toggle('mobile',button.dataset.device==='mobile');document.querySelectorAll('[data-device]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));}));
  apply('ink-teal');
})().catch(error=>{document.getElementById('status').textContent=error.message;});
