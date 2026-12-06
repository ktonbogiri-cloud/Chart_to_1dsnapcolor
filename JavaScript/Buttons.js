function button_on(b,text="",bg_color="#02de98",text_color="#000000"){
    b.style.background = bg_color
    b.style.color = text_color
    b.innerHTML = text
}
function button_off(b,text="",bg_color="#5a5a5a",text_color="#ffffff"){
    b.style.background = bg_color
    b.style.color = text_color
    b.innerHTML = text
}

function button_switch(state,b,text_off="",text_on=""){
    let x = 0;
    if(state){
        button_off(b,text_off)
        x = -60
    }else{
        button_on(b,text_on)
    }
    return [!state,x]
}

function button_switch2(state,b,text_off="",text_on=""){
    if(state){
        button_off(b,text_off,"#222222")
    }else{
        button_on(b,text_on)
    }
    return !state
}

if(mode){
    videoload()
    chartload()
    button_on(hot_switch,"开")
    state.hotmode = true
}else{
    chart = JSON.parse(chart)
    chartextract(chart)
}

function hotmode_switch(b){
    state.hotmode = button_switch2(state.hotmode,b,text_off="关",text_on="开")
    const height = state.hotmode ? 800 : 0;
    const opacity = state.hotmode ? 1 : 0;
    hotmode.style.height = height + "px";
    hotmode.style.opacity = opacity;
    localStorage.setItem("mode",state.hotmode)
    if(state.hotmode){
        chart = localStorage.getItem("chart") || null
        chart = JSON.parse(chart)
        chartextract(chart)
        chartload()
    }
}

if(approximate_mode == 1){
    approximate_switch(document.getElementById("approximate_switch"))
}
function approximate_switch(b){
    state.approximate = button_switch2(state.approximate,b,text_off="关",text_on="开")
    if(state.approximate){
        approximate_mode = 1
    }else{
        approximate_mode = 0
    }
    localStorage.setItem("approximate",approximate_mode)
}

function videodisplay(b){
    state.videodiaplsy = button_switch2(state.videodiaplsy,b,"视频关","视频开")
    if(state.videodiaplsy){
        state.video = true
        videoview.style.display = "block" 
    }else{
        state.video = false
        videoview.style.display = "none" 
        video.pause()
    }
}

function videoplay(){
    if(!state.videoplay){
        video.play()
    }else{
        video.pause()
    }
    state.videoplay = !state.videoplay
}

function videosync(){
    if(videofilename.value == ""){
        return
    }
    
    let offset = localStorage.getItem("video_offset") || 0
    let ct = 0
    if(timelist.length != 0){
        ct = timelist[page]
    }
    ct = ct + offset/1000 - 2

    if(ct < 0){ct = 0}
    video.currentTime = ct;
    
    if(running && state.video){video.play()}
}

function pause_pressd(b){
    if (!state.paused) {
        video.pause()
        if(page >= chartlength){
            pagejump(1-page)
        }
        button_off(b,"继续","#222222","#ffffff")
        running = false;
        animation_array.forEach(an =>{
            clearTimeout(an);
        })
        animation_array.length = 0;
    } else {
        running = true;
        if(state.videodiaplsy){
            videosync()
        }
        button_on(b,"播放中","#02de98","#000000")
        nx = startx
        prevtime = Date.now()
        requestAnimationFrame(start);
    }
    red_pos = 0;
    state.paused = !state.paused
    localStorage.setItem("page",page)
}

function chartapply(){
    chartname = document.getElementById("chartfileurl").value
    tip.innerText = `已切换谱面${chartname}`
    localStorage.setItem("chartname",`outputcharts/${chartname}.json`)
    charturl = `outputcharts/${chartname}.json`
    loadchart(charturl)
    chart_refresh()
}

function bgapply(){
    bgname = document.getElementById("bgfileurl").value;
    localStorage.setItem("bgname",`bg/${bgname}.png`)
    chartplaywindow.style.setProperty("--bgimage", `url('bg/${bgname}.png')`);
}

function audiooffsetapply(){
    if(audio_offset.value < 0){
        audio_offset.value = 0
        tip.innerHTML = "此偏移值不可低于0"
    }
    localStorage.setItem("audio_offset",audio_offset.value);
}

function audiooffsetplus(){
    audio_offset.value = parseInt(audio_offset.value) + 10
    audiooffsetapply()
}

function audiooffsetred(){
    audio_offset.value = parseInt(audio_offset.value) - 10
    audiooffsetapply()
}

function audiooffsetreset(){
    audio_offset.value = audio_offset.value == 0 ? 500 : 0;
    audiooffsetapply()
}

function audio_on_off(b){
    state.audio_on = button_switch2(state.audio_on,b,"打击关","打击开") 
}

function videooffsetapply(){
    localStorage.setItem("video_offset",video_offset.value);
}

function videooffsetplus(){
    video_offset.value = parseInt(video_offset.value) + 10
    videooffsetapply()
}

function videooffsetred(){
    video_offset.value = parseInt(video_offset.value) - 10
    videooffsetapply()
}

function videooffsetreset(){
    video_offset.value = 0
    videooffsetapply()
}

function videovolumereset(){
    audiosizeslider.value = 100
    video.volume = 1
}

function videosizereset(){
    videosizeslider.value = 60
    video.style.height = 60 + "vh"
}

function jubeatchartopen(lock=true){
    const chartshow = document.getElementById("chartshow");
    state.jubeat_window = button_switch2(state.jubeat_window,document.getElementById("jubeat_fold"),"J","J")
    if(state.phi_window&&lock){
        phichartopen(false)
    }
    if(state.jubeat_window){
        chartshow.classList.toggle("open");
        for(let i=0;i<=15;i++){
            cs.innerHTML += `<div id="note${i}" style="position:absolute;width:120px;height: 120px;left:${i%4*130+400}px;top:${Math.floor(i/4)*130+50}px;
            background:#111111;user-select: none;border-radius: 4px;font-size: 58px;display:grid;place-items: center;text-shadow: 3px 3px 3px #000000;"></div>`
        }
    }else{
        chartshow.classList.toggle("open",false);
        cs.innerHTML = ""
    }
}

function phichartopen(lock=true){
    const chartshow = document.getElementById("chartshow");
    state.phi_window = button_switch2(state.phi_window,document.getElementById("phi_fold"),"P","P")
    if(state.jubeat_window&&lock){
        jubeatchartopen(false)
    }
    if(state.phi_window){
        chartshow.classList.toggle("open");
        cs.innerHTML = `<div id="phichart" style="position:absolute;width:1340px;height: 840px;left:-15px;top:0px;overflow:hidden;
        background:#111111;user-select: none;border-radius: 4px;font-size: 58px;display:grid;place-items: center;text-shadow: 3px 3px 3px #000000;">
        <div id="judgeline" style="position:absolute;bottom:120px;height:3px;width:3000px;background:#ffffff"></div>
        </div>`
        phichart = document.getElementById(`phichart`)
        phinotes.constnewnotes(64)
    }else{
        chartshow.classList.toggle("open",false);
        cs.innerHTML = ""
    }
}

function settingfold(){
    localStorage.setItem("settingopen",state.settingopen)
    const e = document.getElementById('settingwindow')
    e.style.width = (state.settingopen ? 400 : 0) + "px";
    e.style.paddingLeft = (state.settingopen ? 20 : 0) + "px" ;
    e.style.marginRight = (state.settingopen ? 10 : 0) + "px";
    e.style.opacity = state.settingopen ? 1 : 0;
    state.settingopen = button_switch2(state.settingopen,document.getElementById('divider'))
}
state.settingopen = parseInt(localStorage.getItem("settingopen")) || 0
settingfold()

function panelwindowopen(){
    const sw = document.getElementById("panelwindow");
    if(state.panelwindow){
        sw.style.opacity = 1
        sw.style.bottom = "10px"
        document.getElementById("panel_fold").style.transform += "rotateX(180deg)"
    }else{
        sw.style.opacity = 0
        sw.style.bottom = "-100px"
        document.getElementById("panel_fold").style.transform += "rotateX(180deg)"
    }
    state.panelwindow = !state.panelwindow
}

function StaticBPM_switch(b){
    state.staticBPM = button_switch2(state.staticBPM,b,"可变拍号/BPM","固定拍号/BPM")
    document.getElementById("StaticSG").style.display = state.staticBPM ? "block" : "none";
    document.getElementById("StaticBPM").style.display = state.staticBPM ? "block" : "none";
    document.getElementById("varBPM").style.display = !state.staticBPM ? "block" : "none";
}
StaticBPM_switch(document.getElementById("StaticBPM_switch"))

function dargshow_switch(b){
    state.dragshow = button_switch2(state.dragshow,b,"D","D")
    chart_refresh()
}

function flickshow_switch(b){
    state.flickshow = button_switch2(state.flickshow,b,"F","F")
    chart_refresh()
}

function beatcomboswitch(b){
    state.beatcomboshow = button_switch2(state.beatcomboshow,b,"N","N")
    chart_refresh()
}

function bga_switch(b){
    state.bga = button_switch2(state.bga,b,"A","A")
    if(state.bga){
        border.style.animation = "loading 15s linear infinite"
    }else{
        border.style.animation = "none"
    }
    chart_refresh()
}

function fullscreen() {
    const el = document.documentElement;
    if (el.requestFullscreen) {
        el.requestFullscreen();
    }
}