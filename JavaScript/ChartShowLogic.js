function snapcolor(note,mode = 1){
    let [src,count,span,text_alpha,text,noteindex,notecolor,notenum,notetype] = coloring(note);
    if(!src)return;
    if(state.beatcomboshow){beatcomboopacity = 1}else{beatcomboopacity = 0}
    
    const colornote = snapcolors.acquire()
    const animation_speed = 0.17
    
    colornote.container.setAttribute("noteindex",noteindex)
    colornote.container.setAttribute("notecolor",notecolor)
    colornote.container.setAttribute("notenum",notenum)
    colornote.container.setAttribute("count",count)
    colornote.container.setAttribute("span",span)
    colornote.container.setAttribute("notetype",notetype)
    
    colornote.image.setAttribute("href",src)
    colornote.image.setAttribute("opacity",0.52)

    colornote.text1.setAttribute("font-size",12)
    colornote.text1.textContent = text

    const note_x = note["beat"]
    if(mode === 1){//主
        colornote.text1.setAttribute("opacity",text_alpha)
        colornote.container.style.setProperty("--x",`${150*note_x/12}px`) 
        colornote.container.style.setProperty("--ox",`${150*note_x/12+36}px`) 
        colornote.container.style.setProperty("--oy",`${aper.y3}px`) 
        colornote.container.style.setProperty("--type",`t`) 
        if(mode === 1) colornote.container.style.animation = `fadeIn ${animation_speed}s ease-out forwards`
    }else if(mode === 2){//下一节
        colornote.text1.setAttribute("opacity",0)
        colornote.container.style.setProperty("--x",`${150*note_x/12}px`) 
        colornote.container.style.setProperty("--ox",`${150*note_x/12+30}px`) 
        colornote.container.style.setProperty("--oy",`${aper.y3}px`) 
        colornote.container.style.setProperty("--type",`n`) 
        colornote.container.style.animation = `fadeIn2 ${animation_speed}s ease-out forwards`
        if(note_x == 0){
            const snapcolornote = snapcolors.acquire()
            snapcolornote.image.setAttribute("href",src)
            snapcolornote.image.setAttribute("opacity",0.52)
            snapcolornote.container.style.transform = `translateX(${lengthx+12}px)`
        }
    }else if(mode === 3){//淡出
        colornote.text1.setAttribute("opacity",0)
        colornote.container.style.setProperty("--x",`${150*note_x/12}px`) 
        colornote.container.style.setProperty("--ox",`${150*note_x/12+36}px`) 
        colornote.container.style.setProperty("--oy",`${aper.y3}px`) 
        colornote.container.style.animation = `fadeOut ${animation_speed}s ease-out forwards`
    }
    if(running){
        if(mode === 1){
            const note = colornote.container
            const BPMlist = chart[page]["BPM"]
            const hit_delay = position_to_offset(note,BPMlist)
            const index = note.getAttribute("noteindex").split(",").map(String)
            const delay = (Date.now() - prevtime)/1000 - hit_delay

            // note打击动画/combo刷新/播放打击音效
            const animation = setTimeout(() => {
                notehit_effect(note)
                combonum += count;
                combo_refresh();
                if(state.audio_on){
                    if((note.getAttribute("notetype") == 2)){
                        dragsoundplay(0);
                    }else{
                        hitsoundplay(count,0);
                    }
                }
                chartplay(count,notecolor,index,delay,BPM,notenum)
            },hit_delay*1000,note,count,notecolor,index,delay,BPM,notenum);
            animation_array.push(animation);
        }else if(mode === 2){

        }
    }
    colornote.container.style.display = "block"
}
 
function readchart(){
    if(true){
        tip.innerHTML="当前小节"+page+"  总小节数"+ chartlength
    }

    if(page == NaN){
        tip.innerHTML = "小节序号（beat）错误,请刷新页面"
        localStorage.setItem("beat",1);
        return 
    }else if(page < 1){
        page = 1
    }

    if(!chart){
        tip.innerHTML = "谱面信息错误"
        localStorage.setItem("beat",1);
        return 
    }

    if(page >= chartlength){
        running = false;
        tip.innerHTML = "播放结束，请向前滚动或回到起始位置"
        return
    }
    localStorage.setItem("beat",page);
    
    const main = chart[page]
    const next = chart[page+1]

    lengthx = 1200*main["length"]/4-17.5
    basic_info_update(main,next)
    snapcolors.show.forEach(note => {snapcolors.release(note)})
    snapcolors.show = []
    notenum = 0
    
    for(let note_main of main["notelist"]){
        snapcolor(note_main,1);
        vnum += 1
    }
    for(let note_next of next["notelist"]){
        snapcolor(note_next,2)
    }
    if(page-1 != 0){
        let prev = chart[page-1]
        for(let index_prev of prev["notelist"]){
            snapcolor(index_prev,3)
        }
    }
}

function next_page(){
    prevtime += time_span*1000
    page += 1;
    time_span = part_time_all(chart[page])
    delay_pos = 0
    note_array = []
    red_pos = 0;
    if(state.phi_window)beatline()
    readchart();
}

function chartplay(count,notecolor,index,delay,BPM,notenum){//每次只传入同时刻上的notes
    if(state.phi_window){
        if(index != null){phiplay(notecolor,count,index,delay,BPM)}
        delay_pos += 1
    }
    else if(state.jubeat_window){
        if(index != null){Jubeatplay(notecolor,notenum,index,delay,BPM)}
        delay_pos += 1
    }
}

function start(){
    const process = (((Date.now() - prevtime)/1000)/time_span)*lengthx
    const d_time = (Date.now() - prevtime)/1000
    pos.style.transform = `translateX(${process}px)`
    BPM_refresh(chart[page]["BPM"],process)
    if(d_time > time_span)//下一节
        next_page();
    if(running){requestAnimationFrame(start)}
}

function Jubeatplay(notecolor,notenum,index,delay){
    for(let i of index){
        let hold = false
        if(i.includes("h")){
            t = i.split("h")[1]
            i = i.split("h")[0]
            hold = true
        }
        const 
        notecolors={red:"#FF6666",blue:"#66B2FF",yellow:"#FFD700",green:"#A9D146",violet:"#B266FF",pink:"#FF66B2",clan:"#33FF99",null:"#5c5c5c"}
        nc = notecolors[notecolor],
        note = document.getElementById(`note${i}`);
        note.style.setProperty("--notecolor",nc)
        note.style.color = "rgba(255, 255, 255, 1)";
        note.innerText = notenum;
        note.style.fontWeight = "bold";
        note.style.animation = "";
        void note.offsetWidth;
        note.style.animation = "notefade 0.5s ease-in forwards"; 
        note.style.animationDelay = `-${delay}`

        if(hold){
            let holdnote = note
            holdnote.style.outline = "10px solid #ffffff"
            holdnote.style.outlineOffset = "-5px"
            setTimeout(() => {
                holdnote.style.outline = ""
                holdnote.style.animation = `holdfade ${t/BPM*60}s ease-in forwards`;
            }, 450);
        }
    }
}

function beatline(){
    const line = document.createElement("div");
    const id = crypto.randomUUID();
    line.id = id;
    line.style.cssText = "position:absolute;bottom:120px;height:1px;width:3000px;background:#ffffff;animation:notedrop 0.6s linear forwards;--x:0px"
    phichart.appendChild(line)
    setTimeout(() => {
        document.getElementById(id).remove()
    }, 600);
}

function phiplay(notecolor,count,index,delay,BPM){
    for(let i of index){
        let type = 1
        let t = 0
        if(i.includes("h")){
            t = i.split("h")[1]
            i = i.split("h")[0]
            type = 3
        }else if(i.includes("f") && state.flickshow){
            i = i.split("f")[0]
            type = 4
        }else if(i == -1){
            i = 550
        }
        const nc = notecolors[notecolor];
        const id = crypto.randomUUID();
        const newnote = phinotes.acquire();
        newnote.id = id;
        newnote.style.background = nc;
        newnote.style.setProperty("--x",`${parseInt(i) * 1.2 + 150}px`);
        newnote.style.transformOrigin = `${parseInt(i) * 1.2 + 225}px 50px`;
        newnote.style.animation = "notedrop 0.6s linear forwards";
        newnote.style.animationDelay = `-${delay}s`;

        if(type === 3){
            newnote.style.height = Math.max(t/BPM*2000,40) + "px";
            if(count>1){
                newnote.style.border ="8px solid transparent"
                newnote.style.background = `linear-gradient(to top, ${nc} 0px,${nc} 32px, #ffffff40 22px,#f7f7f740 calc(100% - 30px), #ffffff40 100%) padding-box,linear-gradient(to top,#ffffff 0% ,#ffffff 36px,#ffffff00 36px) border-box`
            }else{
                newnote.style.background = `linear-gradient(to top, ${nc} 0px,${nc} 40px, #ffffff40 30px,#f7f7f740 calc(100% - 30px), #ffffff40 100%) padding-box`
            }
            
            setTimeout(() => {
                document.getElementById(id).style.animation = `holddrop-fade ${t*60/BPM/36}s linear forwards`
            }, 600);
            
            setTimeout(() => {
                phinotes.release(document.getElementById(id))
            },t*60/BPM/36*1000+700);
        }else{
            if(type === 4){
                newnote.style.height = 70 + "px"
                newnote.style.clipPath = `polygon(evenodd, 50% 0%, 100% 50%,  100% 100%, 0% 100%, 0% 50%, 50% 0%,
                                                50% 20%, 80% 50%, 20% 50%, 50% 20%)`;
                newnote.style.background = `linear-gradient(to bottom, #f0f0f0 0%, #f0f0f0 30%, #f0f0f000 30%, #f0f0f000 50%, ${nc} 50%, ${nc} 100%)`
            }

            if(count>1){
                newnote.style.boxShadow = "inset 0 0 0 6px white"
            }
            setTimeout(() => {
                document.getElementById(id).style.animation = `notedrop-fade 0.1s linear forwards`
            }, 600);

            setTimeout(() => {
                phinotes.release(document.getElementById(id))
            }, 700);
        }
    }
}

