const
bpmtext = document.getElementById("BPM")
bpmbg = document.getElementById("BPMbg")
pos = document.getElementById("pos")

rectbody = document.getElementById("mainbg")
bodybg = document.getElementById("currentbg")
cbg = document.getElementById("cbg")
currentbeats = document.getElementById("current_beats")

tip = document.getElementById("tip")
chartplaywindow = document.getElementById("chartplaywindow")

combo = document.getElementById("combo")
combobg = document.getElementById("combobg")
beats_tempbg = document.getElementById("beats_tempbg")

star = document.getElementById("star")
cs = document.getElementById("chart")
border = document.getElementById("border")
jumpto = document.getElementById("jumpto")

hotmode = document.getElementById("hotmode")
hot_switch = document.getElementById("hotmode_switch")

mainbgheightslider = document.getElementById("mainheight")
BPMbg = document.getElementById("BPMbg")

video = document.getElementById("video")
videosizeslider = document.getElementById("videosizeslider")
videosize = document.getElementById("videosize")
video_panel = document.getElementById("video_panel")
videoview = document.getElementById("videoview")
video_offset = document.getElementById("video_offset")
videofilename = document.getElementById("videofilename")
videofilename.value = localStorage.getItem("videofilename") || ""

audio_on = document.getElementById("audio_on")
audio_offset = document.getElementById("audio_offset")

originchartinput = document.getElementById("originchartinput")
originchartinput.value = localStorage.getItem("origincharturl") || ""

charttype = document.getElementById("charttype")
charttype.value = localStorage.getItem("charttype") || "J"

bpmlistorigin = {1:[123,4,4,"4/4"]}
bpmlist = document.getElementById("bpmlist")
bpmlist.value = localStorage.getItem("bpmlist") || JSON.stringify(bpmlistorigin)

chartoffset = document.getElementById("chartoffset")
chartoffset.value = localStorage.getItem("chartoffset") || 0

maimaidif = document.getElementById("MAIMAIDIF")
maimaidiftext = document.getElementById("MAIMAIDIFTEXT")
maimaidif.value = localStorage.getItem("maimaidif") || 1

phichart = document.getElementById(`phichart`)

class notepool{
    constnewnotes(num=64){
        this.avb = []

        for(let i = 0; i<num; i++){
            const newnote = document.createElement("div");
            newnote.classList.add("mainfont")
            newnote.id = ""
            newnote.style.cssText = `
                will-change:transform;
                display:none;
                position: absolute;
                border-radius: 10px;
                width: 150px;
                height: 40px;
                bottom: 120px;
                background: none;
                opacity: 1;
                left:-200px;
                color: #ffffff;
                filter: brightness(1.2);
                box-sizing: border-box;
            `;
            newnote.style.setProperty("--x",`100px`);
            phichart.appendChild(newnote);
            this.avb.push(newnote)
        }
    }

    acquire(){
        if(this.avb.length === 0){
            return "none";
        }
        const newnote = this.avb.pop();
        newnote.style.display = "block";
        return newnote;
    }

    release(note){
        note.style.height = 40 + "px"
        note.style.boxShadow = ""
        note.style.background = ""
        note.style.height = "40px"
        note.id = ""
        note.style.border = ""
        note.style.display = "none"
        note.style.animation = ""
        note.style.opacity = "1"
        note.style.clipPath = ``
        this.avb.push(note)
    }
}

const aper = {width:70,y1:-800,y2:0,y3:0}
const SVG_NS = "http://www.w3.org/2000/svg"
class scnotepool{
    InitStyle(note){
        note.container.classList.add("gpu")
        note.container.style.display = "none"
        note.container.style.position = "absolute"
        note.container.style.width = aper.width + "px"
        note.container.style.left = 0 + "px"
        note.container.style.top = aper.y2 + "px"
        note.container.id = crypto.randomUUID()
        note.container.setAttribute("--type","")

        note.image.setAttribute("width",`${aper.width}`)
        note.image.setAttribute("position","absolute")
        note.image.setAttribute("opacity","1")
        note.image.setAttribute("y","-2")
        note.image.setAttribute("x","0")
        note.image.setAttribute("href","NoteTexture/old/nclan.png")

        note.text1.setAttribute("position","absolute")
        note.text1.setAttribute("opacity","0")
        note.text1.setAttribute("font-size","10")
        note.text1.setAttribute("font-weight","bold")
        note.text1.setAttribute("text-anchor","middle")
        note.text1.setAttribute("y","10")
        note.text1.setAttribute("x","35")
        note.text1.setAttribute("fill","white")
        note.text1.textContent = "1/1"

        note.text2.setAttribute("position","absolute")
        note.text2.setAttribute("opacity","0")
        note.text2.setAttribute("font-size","10")
        note.text2.setAttribute("font-weight","bold")
        note.text2.setAttribute("text-anchor","middle")
        note.text2.setAttribute("y","64")
        note.text2.setAttribute("x","35")
        note.text2.setAttribute("fill","white")
        note.text2.textContent = "1"
    }

    constnewnotes(num=128){
        this.avb = [];
        this.show = [];
        for(let i = 0; i<num; i++){
            const container = document.createElementNS(SVG_NS,"svg");
            const image = document.createElementNS(SVG_NS,"image");
            const text1 = document.createElementNS(SVG_NS,"text");
            const text2 = document.createElementNS(SVG_NS,"text");

            container.appendChild(image);
            container.appendChild(text1);
            container.appendChild(text2);
            currentbeats.appendChild(container);

            const group = {
                container:container,
                image:image,
                text1:text1,
                text2:text2
            }
            this.InitStyle(group);
            this.avb.push(group);
        }
    }

    acquire(){
        if(this.avb.length === 0)
            return "none";
        const newnote = this.avb.pop();
        this.show.push(newnote);
        newnote.container.style.animation = "none";
        void newnote.container.getBoundingClientRect();
        return newnote;
    }

    release(note){
        this.InitStyle(note);
        this.avb.push(note);
    }
}

const phinotes = new notepool()
const snapcolors = new scnotepool()
snapcolors.constnewnotes(128)