//全局变量：指针起始位置（startx），小节序号（page），实时BPM，以及好多东西
const startx = -17.5
const notex = 0
const animation_array = []
let page = parseInt(localStorage.getItem("page") || 1)
let BPM = 0;
let chartlength = null
let red_pos = 0
let delay_pos = 0
let offset =  parseInt(localStorage.getItem("audio_offset") || 0)
let running = false
let combonum = 0
let prevtime = Date.now()
let time_span = 0
let filename = localStorage.getItem("filename") || null
let notenum = 0,vnum = 0
const timelist =[]
const colorname = ["red", "blue", "green", "yellow","violet","pink","un"]
const colorurls = {},multiplecolorurls = {},dragcolorurls = {},flickcolorurls = {},mulflickcolorurls = {}
const NoteTextureFolder = "NoteTexture"
const notecolors={red:"#FF6666",blue:"#66B2FF",yellow:"#FFD700",green:"#A9D146",violet:"#B266FF",pink:"#FF66B2",clan:"#33FF99",null:"#5c5c5c"}

colorname.forEach(n =>{
    const tap = new Image()
    tap.src = `${NoteTextureFolder}/${n}_light.png`
    tap.decode().then(() => {})
    colorurls[n] = tap

    const drag = new Image()
    drag.src = `${NoteTextureFolder}/${n}_drag.png`
    drag.decode().then(() => {})
    dragcolorurls[n] = drag

    const mul = new Image()
    mul.src = `${NoteTextureFolder}/${n}_m.png`
    mul.decode().then(() => {})
    multiplecolorurls[n] = mul

    const flick = new Image()
    flick.src = `${NoteTextureFolder}/${n}_f.png`
    flick.decode().then(() => {})
    flickcolorurls[n] = flick

    const mflick = new Image()
    mflick.src = `${NoteTextureFolder}/${n}_mf.png`
    mflick.decode().then(() => {})
    mulflickcolorurls[n] = mflick
})

const state ={
    dragshow:false,
    flickshow:true,
    beatcomboshow:false,
    flickstyle:1,
    paused:true,
    jubeat_window:false,
    phi_window:false,
    window_all:true,
    video:false,
    videodiaplsy:false,
    videoplay:false,
    audio_on:true,
    panelwindow:false,
    hotmode:false,
    bga:false,
    approximate:false,
    settingopen:0,
    staticBPM:true,
}