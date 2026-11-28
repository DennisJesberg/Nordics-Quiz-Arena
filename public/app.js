const $=id=>document.getElementById(id),socket=io();let code="",role="";
function show(id){["home","master","join"].forEach(x=>$(x).classList.toggle("hidden",x!==id));}
$("showMaster").onclick=()=>show("master");$("showJoin").onclick=()=>show("join");document.querySelectorAll(".back").forEach(b=>b.onclick=()=>show("home"));
$("max").oninput=e=>$("maxVal").textContent=e.target.value;
$("login").onclick=async()=>{const r=await fetch("/api/master/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:$("password").value})}),d=await r.json();if(d.ok){location.reload();return;}$("loginMsg").textContent=d.error||"";if(r.ok){$("loginBox").classList.add("hidden");$("masterBox").classList.remove("hidden");}};
$("logout").onclick=async()=>{await fetch("/api/master/logout",{method:"POST"});$("masterBox").classList.add("hidden");$("loginBox").classList.remove("hidden");};
$("create").onclick=async()=>{const r=await fetch("/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({maxPlayers:$("max").value})}),d=await r.json();if(!r.ok)return alert(d.error);code=d.room.code;role="host";$("code").textContent=code;$("invite").href=d.inviteUrl;$("invite").textContent=d.inviteUrl;$("lobby").classList.remove("hidden");socket.emit("host:join",{code},x=>{if(x.error)alert(x.error);});};
$("joinBtn").onclick=()=>{const c=$("roomCode").value.trim().toUpperCase();socket.emit("player:join",{code:c,name:$("playerName").value},d=>{ $("joinMsg").textContent=d.error||"";if(d.ok){code=c;role="player";$("playerLobby").classList.remove("hidden");render(d.room.players,$("playerList"));}});};
function render(players,ul){ul.innerHTML="";players.forEach(p=>{const li=document.createElement("li");li.textContent=p.name+" — "+(p.connected?"Online":"Verbindung unterbrochen");ul.append(li);});}
socket.on("room:update",r=>{if(r.code!==code)return;if(role==="host"){$("count").textContent=`${r.players.length} von ${r.maxPlayers} Spielern`;render(r.players,$("hostPlayers"));}else if(role==="player")render(r.players,$("playerList"));});
const m=location.pathname.match(/^\/join\/([A-Z0-9]+)/i);if(m){show("join");$("roomCode").value=m[1].toUpperCase();}
fetch("/api/master/status").then(r=>r.json()).then(d=>{if(d.loggedIn){$("loginBox").classList.add("hidden");$("masterBox").classList.remove("hidden");}});
