// Match the viewer's dark room, glass shelf and warm case lighting.
export const style = `
:root { color-scheme:dark; background:#0f1f1c; color:#e6f0ed; font:16px/1.5 "Schibsted Grotesk",system-ui,sans-serif }
body { margin:0 }
* { box-sizing:border-box }
[hidden] { display:none!important }
main { margin:auto; max-width:1100px; padding:0 clamp(16px,4vw,48px) 48px; overflow-wrap:anywhere }
header,.controls,.caption { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap }
header { padding:22px 0; border-bottom:1px solid #35524a }
h1,h2,h3,p { margin:0 }
h1,h2 { font-size:1.15rem; letter-spacing:-.03em }
h1 { color:#bfe3d8 }
h3 { font-size:clamp(2rem,4vw,3rem); line-height:1.08; letter-spacing:-.045em; margin:34px 0 10px }
p { color:#bdd3cc; margin:8px 0 }
button,input,select { max-width:100%; min-height:46px; font:inherit; border:1px solid #7f9d94; border-radius:6px; padding:10px 16px }
button,summary { font-weight:700; cursor:pointer; color:#bfe3d8; background:transparent }
button:hover { background:#23594e }
button.primary { color:#12332d; background:#f4b93a; border-color:transparent }
button.primary:hover { background:#ffcf6e }
button:disabled,select:disabled { opacity:.58; cursor:default }
:focus-visible { outline:3px solid #f4b93a; outline-offset:4px }
label { display:grid; gap:6px; font-weight:650 }
input,select { background:#fff; color:#12332d; color-scheme:light; width:100%; font-weight:500; text-overflow:ellipsis }
fieldset { margin:24px 0; padding:20px; border:1px solid #55776d; border-radius:6px }
fieldset p { margin-bottom:16px }
.controls { align-items:end; margin:20px 0 }
.controls label { flex:1 1 270px; min-width:0 }
.case { background:#0e2b26; margin:24px 0 0; padding:clamp(16px,3vw,32px); border-radius:6px }
.glass { position:relative; border:1px solid #6f9388; border-bottom:none; border-radius:6px 6px 0 0; overflow:hidden;
 background:radial-gradient(ellipse 62% 125% at 50% 0%,#fff1c4,#ebd391 24%,#a9b583 50%,#1b443b 100%) }
.glass:before { content:""; position:absolute; inset:0 14% auto; height:5px; background:#fffbec; box-shadow:0 0 26px 8px #fff1be; border-radius:4px }
.shelf { height:10px; margin:0 -6px; background:linear-gradient(#fff,#a9c6bd); border-radius:2px }
.objects { display:flex; justify-content:center; align-items:end; height:clamp(150px,25vw,245px); padding:0 5%; gap:2% }
.object { flex:0 1 22%; aspect-ratio:4/5; max-height:57%; transform:rotate(-5deg); transform-origin:bottom right; background:white;
 border:6px solid white; box-shadow:0 5px 16px #102e2880; display:grid; place-items:center; color:#12332d; overflow:hidden }
.object:first-child { flex-basis:32%; max-height:77%; transform:none; order:2 }
.object:last-child:not(:nth-child(2)):not(:only-child) { order:3; transform:rotate(5deg); transform-origin:bottom left }
.photo,.video { aspect-ratio:4/3; background:linear-gradient(145deg,transparent 58%,#286070 58%),linear-gradient(35deg,#4e8794 45%,transparent 45%),radial-gradient(circle at 68% 28%,#ffedbe 10%,#bddce0 11%) }
.object span { font-size:clamp(18px,4vw,40px); font-weight:bold }
.video span { color:white; background:#12332d; border-radius:100%; padding:0 .35em }
.audio { border-radius:100%; aspect-ratio:1; background:radial-gradient(#f4b93a 30%,#12332d 31%); border-color:#12332d }
.document { background:repeating-linear-gradient(white 0 11px,#a9c6bd 11px 13px) }
.document span { background:white; padding:4px; font-size:1rem }
.caption { margin-top:18px }
.caption strong { font-size:1.4rem; letter-spacing:-.03em; text-decoration:underline #f4b93a 2px; text-underline-offset:5px }
.caption small { color:#d5e4df }
details { border-top:1px solid #35524a; margin-top:36px; padding-top:18px }
summary { padding:6px 0 }
details button { margin:4px 0 }
pre { white-space:pre-wrap; font-size:.875rem; overflow-wrap:anywhere }
[role=alert] { color:#ffbdb2; border-left:3px solid; padding-left:12px }
[role=status],[data-saved] { color:#fbe3ae }
[aria-label="Review plan"] { background:#1a302b; padding:20px; margin-top:20px; border-radius:6px }
@media(max-width:540px) { .controls button { width:100% } .case { margin-inline:-10px } }
`;
