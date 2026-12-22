' Movies, episodes and live channels. Roku's own Video controls handle pause, seeking and captions (press *).
sub init()
    for each id in ["video", "info", "logo", "line1", "line2", "line3", "skip", "note", "tick", "hide", "settle"]
        m[id] = m.top.findNode(id)
    end for
    m.video.observeField("state", "onState")
    m.video.observeField("position", "onPosition")
    m.video.notificationInterval = 1
    ' closest Roku has to the web player's captions (no rounded corners); a style the user set in Roku's settings wins
    m.video.captionStyle = {
        "Text/Font": "Sans Serif Proportional",
        "Text/Effect": "None",
        "Text/Size": "Medium",
        "Text/Color": "White",
        "Text/Opacity": "100%",
        "Background/Color": "Black",
        "Background/Opacity": "50%",
        "Window/Opacity": "Off"
    }
    m.skip.observeField("selected", "onSkip")
    m.tick.observeField("fire", "report")
    m.hide.observeField("fire", "hideInfo")
    m.settle.observeField("fire", "openChannel")
    m.top.observeField("active", "onActive")
    m.top.observeField("visible", "onGone")
    m.segments = []
    m.skipped = {}
    m.channels = []
    m.plan = invalid
    m.version = 0
    m.live = false
    m.seg = invalid
    m.item = invalid
    m.nextId = ""
    m.retried = false
end sub

sub onActive()
    p = m.top.params
    m.id = p.id
    m.live = p.live = true
    m.video.setFocus(true)
    if m.live
        m.video.enableUI = false ' OK, up and down change channels instead
        loadChannels()
        tune()
    else
        m.startAt = Val(p.start) / 10000000#
        api("GET", "/Items/" + m.id + "?userId=" + m.global.userId, "onItem")
        api("GET", "/MediaSegments/" + m.id, "onSegments")
        request(false)
    end if
end sub

' ---------- what this Roku can play ----------
function canVideo(codec as string) as boolean
    r = CreateObject("roDeviceInfo").CanDecodeVideo({ "Codec": codec })
    return r <> invalid and r.Result = true
end function

function canAudio(codec as string) as boolean
    r = CreateObject("roDeviceInfo").CanDecodeAudio({ "Codec": codec, "ChCnt": 6 })
    return r <> invalid and r.Result = true
end function

function profile() as object
    video = "h264"
    hls = "h264"
    if canVideo("hevc")
        video = video + ",hevc"
        hls = "h264,hevc"
    end if
    if canVideo("vp9") then video = video + ",vp9"
    if canVideo("av1") then video = video + ",av1"
    audio = "aac,mp3,flac"
    hlsAudio = "aac"
    channels = "2"
    if canAudio("ac3")
        audio = audio + ",ac3"
        hlsAudio = "ac3,aac"
        channels = "6"
    end if
    if canAudio("eac3")
        audio = audio + ",eac3"
        hlsAudio = "eac3," + hlsAudio
        channels = "6"
    end if
    limits = []
    if Instr(1, CreateObject("roDeviceInfo").GetVideoMode(), "2160") = 0
        limits.push({ "Type": "Video", "Conditions": [{ "Condition": "LessThanEqual", "Property": "Width", "Value": "1920", "IsRequired": false }] })
    end if
    hlsTs = { "Container": "ts", "Type": "Video", "Protocol": "hls", "Context": "Streaming", "VideoCodec": "h264", "AudioCodec": hlsAudio, "MaxAudioChannels": channels, "MinSegments": 1, "BreakOnNonKeyFrames": true }
    hlsMp4 = { "Container": "mp4", "Type": "Video", "Protocol": "hls", "Context": "Streaming", "VideoCodec": hls, "AudioCodec": hlsAudio, "MaxAudioChannels": channels, "MinSegments": 1, "BreakOnNonKeyFrames": true }
    if m.live
        ' Jellyfin only looks at MPEG-TS profiles for live channels
        return { "MaxStreamingBitrate": 120000000, "DirectPlayProfiles": [], "TranscodingProfiles": [{ "Container": "ts", "Type": "Video", "Protocol": "hls", "Context": "Streaming", "VideoCodec": "h264", "AudioCodec": "aac", "MaxAudioChannels": "2", "MinSegments": 1, "SegmentLength": 2, "BreakOnNonKeyFrames": true }], "CodecProfiles": [], "ContainerProfiles": [], "SubtitleProfiles": [] }
    end if
    return {
        "MaxStreamingBitrate": 120000000
        "DirectPlayProfiles": [{ "Container": "mp4,m4v,mov,mkv", "Type": "Video", "VideoCodec": video, "AudioCodec": audio }]
        "TranscodingProfiles": [hlsMp4, hlsTs]
        "CodecProfiles": limits
        "ContainerProfiles": []
        "SubtitleProfiles": [{ "Format": "srt", "Method": "External" }, { "Format": "pgssub", "Method": "Encode" }, { "Format": "dvdsub", "Method": "Encode" }]
    }
end function

sub request(forceStream as boolean)
    m.version = m.version + 1
    m.note.text = ""
    body = {
        "UserId": m.global.userId
        "DeviceProfile": profile()
        "MaxStreamingBitrate": 120000000
        "EnableDirectPlay": not forceStream and not m.live
        "EnableDirectStream": not m.live
        "EnableTranscoding": true
        "AllowVideoStreamCopy": true
        "AllowAudioStreamCopy": true
        "AutoOpenLiveStream": true
    }
    api("POST", "/Items/" + m.id + "/PlaybackInfo?userId=" + m.global.userId, "onPlan", body, { version: m.version, forced: forceStream })
end sub

sub onPlan(event as object)
    ctx = event.getRoSGNode().context
    if ctx.version <> m.version then return
    r = event.getData()
    if not r.ok or not has(r.json, "MediaSources") or r.json.MediaSources.count() = 0
        fail("The server could not start this.")
        return
    end if
    src = r.json.MediaSources[0]
    direct = src.SupportsDirectPlay = true and str0(src.TranscodingUrl) = "" and not m.live
    if direct and not ctx.forced and not firstAudioIsDefault(src)
        request(true) ' Roku would play the file's first audio track; the server can send the right one
        return
    end if
    m.plan = { source: src, session: str0(r.json.PlaySessionId), method: "DirectPlay" }
    c = CreateObject("roSGNode", "ContentNode")
    c.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    if direct
        c.url = m.global.server + "/jf/Videos/" + m.id + "/stream?static=true&mediaSourceId=" + src.Id + "&playSessionId=" + m.plan.session + "&ApiKey=" + m.global.token
        c.streamFormat = "mp4"
        if Instr(1, LCase(str0(src.Container)), "mkv") > 0 or Instr(1, LCase(str0(src.Container)), "matroska") > 0 then c.streamFormat = "mkv"
    else if str0(src.TranscodingUrl) <> ""
        c.url = m.global.server + "/jf" + src.TranscodingUrl
        c.streamFormat = "hls"
        m.plan.method = "Transcode"
    else
        fail("This Roku cannot play this file.")
        return
    end if
    c.live = m.live
    if m.item <> invalid then titles(c)
    tracks = []
    for each s in streams(src, "Subtitle")
        if str0(s.DeliveryMethod) = "External" and str0(s.DeliveryUrl) <> ""
            u = s.DeliveryUrl
            if Left(u, 4) <> "http" then u = m.global.server + "/jf" + u
            lang = str0(s.Language)
            if lang = "" then lang = "und"
            t = { "TrackName": u, "Language": lang, "Description": str0(s.DisplayTitle) }
            tracks.push(t)
            if src.DefaultSubtitleStreamIndex <> invalid and s.Index = src.DefaultSubtitleStreamIndex then c.SubtitleConfig = t
        end if
    end for
    if tracks.count() > 0 then c.SubtitleTracks = tracks
    if not m.live and m.startAt > 0 then c.PlayStart = Int(m.startAt)
    m.video.content = c
    m.video.control = "play"
    if not m.live
        api("POST", "/Sessions/Playing", "", progress())
        m.tick.control = "start"
    end if
end sub

function streams(src as object, kind as string) as object
    out = []
    if src.MediaStreams = invalid then return out
    for each s in src.MediaStreams
        if s.Type = kind then out.push(s)
    end for
    return out
end function

function firstAudioIsDefault(src as object) as boolean
    a = streams(src, "Audio")
    if a.count() < 2 or src.DefaultAudioStreamIndex = invalid then return true
    return a[0].Index = src.DefaultAudioStreamIndex
end function

sub fail(text as string)
    m.note.text = text + " Press Back."
    m.top.setFocus(true)
end sub

' ---------- movies and episodes ----------
sub onItem(event as object)
    r = event.getData()
    if not r.ok or r.json = invalid then return
    m.item = r.json
    if m.video.content <> invalid then titles(m.video.content)
    if m.item.Type = "Episode" and str0(m.item.SeriesId) <> "" then api("GET", "/Shows/" + m.item.SeriesId + "/Episodes?startItemId=" + m.id + "&limit=2&userId=" + m.global.userId, "onEpisodes")
end sub

sub titles(c as object)
    c.title = str0(m.item.Name)
    if m.item.Type = "Episode" then c.title = str0(m.item.SeriesName) + "  " + episodeCode(m.item) + "  " + c.title
end sub

sub onEpisodes(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") and r.json.Items.count() > 1 then m.nextId = r.json.Items[1].Id
end sub

sub onSegments(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") then m.segments = r.json.Items
end sub

sub onPosition()
    if m.live then return
    t = m.video.position
    found = invalid
    for each s in m.segments
        if t >= num0(s.StartTicks) / 10000000# and t < num0(s.EndTicks) / 10000000# - 1 and m.skipped[str0(s.StartTicks)] = invalid then found = s
    end for
    if found <> invalid and m.seg = invalid
        names = { "Intro": "Skip Intro", "Recap": "Skip Recap", "Preview": "Skip Preview", "Commercial": "Skip Ad", "Outro": "Skip Credits" }
        label = names[str0(found.Type)]
        if label = invalid then return
        if found.Type = "Outro" and m.nextId <> "" then label = "Next Episode"
        m.seg = found
        m.skip.buttons = [label]
        m.skip.visible = true
        m.skip.setFocus(true)
    else if found = invalid and m.seg <> invalid
        closeSkip()
    end if
end sub

sub closeSkip()
    if m.seg <> invalid then m.skipped[str0(m.seg.StartTicks)] = true
    m.seg = invalid
    m.skip.visible = false
    m.video.setFocus(true)
end sub

sub onSkip()
    s = m.seg
    if s = invalid then return
    closeSkip()
    if s.Type = "Outro" and m.nextId <> ""
        playNext()
    else
        m.video.seek = num0(s.EndTicks) / 10000000#
    end if
end sub

sub playNext()
    finish()
    m.top.open = { screen: "PlayerScreen", params: { id: m.nextId, start: "0" }, replace: true }
end sub

function progress() as object
    seconds = m.video.position
    if seconds <= 0 then seconds = m.startAt ' not started yet: keep the resume point
    o = { "ItemId": m.id, "MediaSourceId": m.plan.source.Id, "PlaySessionId": m.plan.session, "IsPaused": m.video.state = "paused", "PlayMethod": m.plan.method, "CanSeek": true }
    ticks& = seconds * 10000000#
    o["PositionTicks"] = ticks& ' a dotted key would be sent in lowercase
    return o
end function

sub report()
    if m.plan <> invalid then api("POST", "/Sessions/Playing/Progress", "", progress())
end sub

sub onState()
    s = m.video.state
    if s = "finished"
        if m.live
            tune()
        else if m.nextId <> ""
            playNext()
        else
            finish()
            m.top.done = true
        end if
    else if s = "error"
        if not m.live and not m.retried and m.plan <> invalid and m.plan.method = "DirectPlay"
            ' the file looked playable but was not: let the server repackage it
            m.retried = true
            if m.video.position > 0 then m.startAt = m.video.position
            request(true)
        else
            fail("Playback stopped.")
        end if
    else if s = "playing"
        m.note.text = ""
        if m.live then m.hide.control = "start"
    else if s = "paused" and not m.live
        report()
    end if
end sub

' Runs once when leaving: tell the server where we stopped and free the stream
sub finish()
    m.tick.control = "stop"
    m.hide.control = "stop"
    m.settle.control = "stop"
    m.version = m.version + 1
    if m.plan <> invalid
        p = m.plan
        if not m.live then api("POST", "/Sessions/Playing/Stopped", "", progress())
        closeStream(p)
        m.plan = invalid
    end if
    m.video.control = "stop"
end sub

sub closeStream(p as object)
    if p.method = "Transcode" then api("DELETE", "/Videos/ActiveEncodings?deviceId=" + esc(m.global.deviceId) + "&playSessionId=" + p.session, "")
    if str0(p.source.LiveStreamId) <> "" then api("POST", "/LiveStreams/Close?liveStreamId=" + esc(p.source.LiveStreamId), "", {})
end sub

sub onGone()
    if m.top.visible = false then finish()
end sub

' ---------- live channels ----------
sub channelsReady()
    showInfo()
end sub

function channelAt() as integer
    for i = 0 to m.channels.count() - 1
        if m.channels[i].Id = m.id then return i
    end for
    return -1
end function

sub showInfo()
    at = channelAt()
    if at < 0 then return
    i = channelInfo(m.channels[at])
    m.logo.uri = i.logo
    m.line1.text = i.number + "   " + i.name
    m.line2.text = i.nowTitle
    m.line3.text = i.nextInfo
    m.info.visible = true
    m.hide.control = "stop"
    m.hide.control = "start"
end sub

sub hideInfo()
    if m.video.state = "playing" then m.info.visible = false
end sub

' Waits a moment, so running through channels does not start them all on the server
sub tune()
    if m.plan <> invalid
        closeStream(m.plan)
        m.plan = invalid
    end if
    m.version = m.version + 1
    m.video.control = "stop"
    m.note.text = "Tuning in"
    m.settle.control = "stop"
    m.settle.control = "start"
    showInfo()
end sub

sub openChannel()
    request(false)
end sub

sub zap(d as integer)
    n = m.channels.count()
    if n = 0 then return
    at = channelAt()
    if at < 0 then at = 0
    m.id = m.channels[(at + d + n) mod n].Id
    tune()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "back"
        finish()
        m.top.done = true
        return true
    end if
    if m.live
        if key = "down" or key = "channelup"
            zap(1)
        else if key = "up" or key = "channeldown"
            zap(-1)
        else if key = "OK"
            if m.info.visible then m.info.visible = false else showInfo()
        else if key = "play"
            if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
        end if
        return true
    end if
    if m.seg <> invalid
        closeSkip() ' any other key means "keep watching"
        return true
    end if
    return false
end function
