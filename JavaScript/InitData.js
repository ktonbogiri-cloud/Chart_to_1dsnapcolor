beat = parseInt(localStorage.getItem("beat")) || 2

chart = localStorage.getItem("chart") || 0

audio_offset.value = localStorage.getItem("audio_offset") || 0

video_offset.value = localStorage.getItem("video_offset") || 0

chartname = localStorage.getItem("chartname") || "RE"

approximate_mode = localStorage.getItem("approximate") || 0

mainbgheightslider.value = localStorage.getItem("mainbgheight") || 700
rectbody.style.bottom = mainbgheightslider.value - 25 + "vh"

let mode = localStorage.getItem("mode") || "null"