let keyPressed = false;

document.onkeydown = (event) => {
    if (document.activeElement.classList.contains("input")) return;
    if(event.key == " "){
        event.preventDefault();
        pause_pressd(pause)
    }else if(event.key == "ArrowLeft"){
        event.preventDefault();
        pagejump(-1)
    }else if(event.key == "ArrowRight"){
        event.preventDefault();
        pagejump(1)
    }else if(event.key == ";"){
        event.preventDefault();
        settingwindowopen()
    }else if(event.key == "v" && !event.ctrlKey){
        videoplay()
    }else if(event.key === "f") {
        document.getElementById("chartplaywindow").requestFullscreen();
    }else if(event.key === "j") {
        jubeatchartopen();
    }else if(event.key === "p") {
        phichartopen();
    }
    keyPressed = true
};

document.addEventListener("keyup", () => {
    keyPressed = false;
});

mainbg.addEventListener("wheel", (e) => {
    if(keyPressed){
        return
    }else if(e.deltaY > 0){
        pagejump(1)
    }else{
        pagejump(-1)
    }
}); 

chartplaywindow.style.zoom = parseFloat(localStorage.getItem("zoom")) || 0.8
let sc = parseFloat(localStorage.getItem("zoom")) || 0.8
chartplaywindow.addEventListener("wheel", (e) => {
    if(e.ctrlKey && e.deltaY > 0){
        e.preventDefault();
        if(sc >= 0.01) sc -= 0.01;
        chartplaywindow.style.zoom = sc
        localStorage.setItem("zoom",sc)
    }else if(e.ctrlKey && e.deltaY < 0){
        e.preventDefault();
        sc += 0.01;
        chartplaywindow.style.zoom = sc
        localStorage.setItem("zoom",sc)
    }
})

function BPMhorizon(){
    BPMbg.style.left = document.getElementById("BPMhorizon").value/10.3 + "%"
    localStorage.setItem("BPMhorizon", document.getElementById("BPMhorizon").value)
}
BPMhorizon()
document.getElementById("BPMhorizon").oninput = () => BPMhorizon()

function BPMheight(){
    BPMbg.style.top = -document.getElementById("BPMheight").value + 1000 + "px"
    localStorage.setItem("BPMheight", document.getElementById("BPMheight").value)
}
BPMheight()
document.getElementById("BPMheight").oninput = () => BPMheight()

function mainhorizon(){
    rectbody.style.left = document.getElementById("mainhorizon").value/10 + "%"
    localStorage.setItem("mainhorizon", document.getElementById("mainhorizon").value)
}
mainhorizon()
document.getElementById("mainhorizon").oninput = () => mainhorizon()

function mainheight(){
    rectbody.style.top = mainbgheightslider.value + "px"
    localStorage.setItem("mainbgheight", mainbgheightslider.value)
}
mainheight()
mainbgheightslider.oninput = () => mainheight()

charttype.onchange = function(){
    if(charttype.value == "M"){
        maimaidif.style.display = "flex"
        maimaidiftext.style.display = "flex"
    }else{
        maimaidif.style.display = "none"
        maimaidiftext.style.display = "none"
    }
}

if(charttype.value == "M"){
    maimaidif.style.display = "flex"
    maimaidiftext.style.display = "flex"
}

videosizeslider.oninput = () => {
    video.style.height = videosizeslider.value + "vh"
}

audiosizeslider.oninput = () => {
    video.volume = audiosizeslider.value/100
}

jumpto.oninput = () => {
    pagejump(jumpto.value-page)
}

video_offset.onchange = () =>{
    videooffsetapply()
}

audio_offset.onchange = () =>{
    offset = parseInt(audio_offset.value)
    audiooffsetapply()
}

document.getElementById('divider').addEventListener('click', settingfold);