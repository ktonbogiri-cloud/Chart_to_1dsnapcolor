function chart_refresh(){
    pos.style.opacity = 0.6;
    pos.style.transform = `translateX(${startx}px)`
    readchart();
    BPM_refresh(chart[page]["BPM"],50)
    tip_info()
    if(!running){
        combo.innerText=0;
        combonum = 0;
    }else{
        videosync()
    }
}

function pagejump(offset){
    if(page + offset < 1){
        tip.innerHTML = "超出最低限制，不可翻页！";
    }else if(page + offset >= chartlength){
        tip.innerHTML = "超出最高限制，不可翻页！";
    }else{
        page += offset
        chart_refresh()
    }
}

function part_time_all(v){
    const len = v["length"]
    let time_length = 0

    for(i = 0;i < len; i++ ){
        if(len - i > 1){
            time_length += 1/v["BPM"][i]*60
        }else{
            time_length += (len-i)/v["BPM"][i]*60
        }
    }
    return time_length
}

function tip_info(){
    if(running){
        tip.innerHTML = `正在播放：${chartname}`
    }else{
        tip.innerHTML = `已选择文件：${chartname}`
    }
}

function combo_refresh(){
    if(combo.innerText != combonum){
        combo.innerText=combonum;
        combo.style.transition = "none";
        combo.style.background = "#a1a1a1";
        void combo.offsetWidth;
        combo.style.transition = "background 0.4s ease";
        combo.style.background = "#2b2b2b"; 
    }
}

function notehit_effect(note){
    const image = note.querySelector('image')
    image.animate([{ transform: `scale(1) `,transformOrigin:`50px 80px`,offset:0,easing: "ease-out",},
                    { transform: `translateY(-4px) scale(1.1)`,offset:0.1,easing: "ease-out",},
                    { transform: "scale(1)",offset:1,easing: " ease-in",}], 
                {duration: 200,fill: "forwards"});
    image.setAttribute("opacity",1)
}

function position_to_offset(note,BPMlist){
    x = parseFloat(note.style.getPropertyValue("--x"))/300
    
    let hit_delay = 0
    for(i = 0;i < x; i++ ){
        hit_delay = 1/BPMlist[i]*60*x
    }
    return hit_delay
}


function BPM_refresh(BPMlist,x){
    const redbeat_div = document.getElementById("rbeat")
    const redbeat_style = redbeat_div.querySelectorAll("div")
    
    for(let style of redbeat_style){
        const red_x = parseFloat(getComputedStyle(style).left)
        if(x > red_x && red_x > red_pos){
            red_pos = red_x
            speed = BPMlist[parseInt(red_pos/300)]/33
            BPM = BPMlist[parseInt(red_pos/300)]
        } 
    }
    
    if(bpmtext.innerText != BPM){
        bpmtext.innerText = BPM;
        bpmbg.style.transition = "none";
        bpmbg.style.background = "#808080";
        void bpmbg.offsetWidth;
        bpmbg.style.transition = "background 0.2s ease";
        bpmbg.style.background = "#ffffff"; 
    }
    
}

function star_movement(next_length){
    if(star.style.left < next_length + 13 + "px"){
        star.style.animation = ""
        void star.offsetWidth
        star.style.animation = "rotatel 0.5s ease-out forwards"
        star.style.opacity = 0.1
        star.style.left = next_length + 13 + "px"
    }else if(star.style.left > next_length + 13 + "px"){
        star.style.animation = ""
        void star.offsetWidth
        star.style.animation = "rotatel 0.5s ease-out forwards"
        star.style.opacity = 0.1
        star.style.left = next_length + 13 + "px"
    }
}


function basic_info_update(main,next){
    const len = main["length"]

    if("sign" in main){
        bsignal = main["sign"]
    }
    const clength = 300*len,nlength = 300*next["length"],scale = 1325/(Math.max(clength,nlength,1200)+125)
    
    cbg.style.width = clength + "px"
    rectbody.style.setProperty("--s", `${scale}`);
    rectbody.style.left = 60
    document.getElementById("page").innerText = page
    document.getElementById("bs").innerText = `${bsignal.split('/')[0]}\n${bsignal.split('/')[1]}`
    let num = len/8 * 8
    document.getElementById("rbeat").innerHTML = ""
    for(i=0;i < num;i++){
        document.getElementById("rbeat").innerHTML += `<div style ="
        position:absolute;border-radius: 10px;width: 36px;height: 36px;background:#444444;
        left: ${300*i+notex+13}px;top:10.5px;opacity: 0.5;box-shadow: 
        inset 2px 2px 4px rgba(0,0,0,0.3),
        inset -2px -2px 4px rgba(255,255,255,0.1);
        "></div>
        `
    }

    bodybg.style.width = Math.max(clength,nlength,1200) + 60 + "px"
    star_movement(nlength)
}

function coloring(note){
    let text_alpha = 0;
    let notecolor = null;
    let noteindex = null;

    let type = note["type"];
    const time = note["beat"]
    const text = note["text"];
    const count = note["count"];
    const span = note["span"];
    const color_c = {red:[24,0],blue:[24,12],yellow:[12,6],green:[6,3],violet:[8,0],pink:[4,0]}
    
    notenum += 1
    if("index" in note){noteindex = note["index"];}else{noteindex = 0}
    opacity = 0.52
    src = ""

    function color(){
        for(c in color_c){
            notecolor = c
            if((time+color_c[c][1])%color_c[c][0] == 0){
                return true
            }
        }
        text_alpha = 1
        notecolor = null
        return false
    }

    function texture(){
        if(buttonstate.flickstyle == 1 && type == 4){
            return
        }else{
            return
        }
    }
    //tap
    function type_1(){
        opacity = 0.52
        if(color()){
            if(count == 1){src = colorurls[c].src}
            else{src = multiplecolorurls[c].src}
        }else{
            if(count == 1){src = colorurls["un"].src}
            else{src = multiplecolorurls["un"].src}
        }   
    }
    //drag
    function type_2(){
        opacity = 0.51
        if(color(time)){
            src = dragcolorurls[c].src
        }else{
            src = dragcolorurls["un"].src
        }   
    }
    //flick
    function type_3(){
        opacity = 0.52
        if(color(time)){
            if(count == 1){src = flickcolorurls[c].src}
            else{src = mulflickcolorurls[c].src}
        }else{
            if(count == 1){src = flickcolorurls["un"].src}
            else{src = mulflickcolorurls["un"].src}
        } 
        id = "f"
    }

    if(type == 1 || type == 3)type_1()
    else if(type == 4 && state.flickshow){type_3()}
    else if(type == 4 && !state.flickshow){type_1();type = 1}
    else if(type == 2 && state.dragshow)type_2()
    else{
        src = false;
    }
    return [src,count,span,text_alpha,text,noteindex,notecolor,notenum,type]
}