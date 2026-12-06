function chartextract(chart){
    if(chart != null && chart != 0){
        console.log(chart);
        
        chartname = localStorage.getItem("filename") || null
        page = parseInt(localStorage.getItem("beat")) || 1

        readchart();
        chartlength = Object.keys(chart).length - 2;
        document.getElementById("chartname").textContent = JSON.stringify(chartname.replace(/\.[^.]+$/, "").replace(/\.[^.]+$/, ""));
        
        timelist_update()
        tip_info()
    }else{
        tip.innerHTML = "无缓存文件，请上传"
    }
}

function timelist_update(){
    let part_time = 0
    for(b = 1 ; b <= chartlength; b++){
        timelist.push(part_time)
        part_time += part_time_all(chart[b])
    }
}

async function chartload() {
    let chartfile = document.getElementById("chartfilename").value
    chartname = "热修改文件"
    const res = await fetch(`${chartfile}.json`);
    chart = await res.json();
    chartlength = Object.keys(chart).length - 2;
    chart_refresh()
    timelist_update()
    tip_info()
}

async function videoload() {
    let videofilename = document.getElementById("videofilename").value
    localStorage.setItem("videofilename",videofilename)
    videoshow(videofilename)
    tip.innerHTML = "视频已加载"
}

document.getElementById("chartfileurl").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    chartname = file.name
    localStorage.setItem("filename",chartname)

    const reader = new FileReader();
    reader.onload = (ev) => {
        chart = JSON.parse(ev.target.result);
        localStorage.setItem("chart", JSON.stringify(chart));
        chartextract(chart)
    };
    reader.readAsText(file);
};

let file = null;
document.getElementById("videourl").onchange = (e) => {
    file = e.target.files[0];
    if (!file) return;
    videoname = file.name
    document.getElementById("videoname").innerHTML = videoname
    tip.innerHTML = `已加载视频文件${videoname}`

    const videourl = URL.createObjectURL(file);
    videoshow(videourl)
};

function videoshow(videourl){
    video.src = videourl;
    videoview.style.display = "block"

    state.video = true
    state.videodiaplsy = false
    videodisplay(document.getElementById("videoshow"))
}

async function process(){
    const url = originchartinput.value
    const charttypetext = charttype.value
    const maimainum = maimaidif.value
    let bpmlisttext = JSON.parse(bpmlist.value)
    if(state.staticBPM){
        const SBPM = parseInt(document.getElementById("StaticBPM").value)
        const SSG = document.getElementById("StaticSG").value
        const SSG1 = parseInt(document.getElementById("StaticSG").value[0])
        const SSG2 = parseInt(document.getElementById("StaticSG").value[2])
        bpmlisttext = JSON.parse(`{"1":[${SBPM},${SSG1/(SSG2/4)},${SSG1/(SSG2/4)},"${SSG}"]}`)
    }
    const chartoffsettext = chartoffset.value
    const chartlist = []

    localStorage.setItem("chartoffset", chartoffsettext)
    localStorage.setItem("origincharturl", url)
    localStorage.setItem("charttype", charttypetext)
    localStorage.setItem("bpmlist",JSON.stringify(bpmlisttext))
    localStorage.setItem("maimaidif",maimainum)
    
    if(!url){
        tip.innerHTML = "路径未输入"
        return
    }

    if(!bpmlisttext[1] || bpmlisttext[1].length != 4){
        console.log(bpmlisttext[1],bpmlisttext[1].length);
        tip.innerHTML = "BPM列表错误"
        return
    }

    chartlist.push(url)
    chartlist.push(charttypetext)
    chartlist.push(bpmlisttext)
    chartlist.push(chartoffsettext)
    chartlist.push(maimainum)
    chartlist.push(approximate_mode)
    
    await fetch('../chartlistfetch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(chartlist)
    })

    await fetch('../process')
    chartload()
    tip.innerHTML = "已执行"
}