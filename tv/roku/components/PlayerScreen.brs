' Movies, episodes and live channels. The parts: controls.brs (time bar, buttons, menus), tracks.brs (subtitles, audio,
' quality), together.brs (watch parties) and live.brs (channel names and programs).
sub init()
    for each id in ["video", "info", "logo", "line1", "line2", "line3", "skip", "note", "tick", "hide", "settle"]
        m[id] = m.top.findNode(id)
    end for
    m.video.observeField("state", "onState")
    m.video.observeField("position", "onPosition")
    m.video.observeField("availableSubtitleTracks", "applySubtitle")
    m.video.notificationInterval = 0.5
    m.video.seekMode = "accurate"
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
    m.hide.observeField("fire", "onHide")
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
    m.convert = false ' the file itself turned out not to play here
    m.audio = invalid
    m.sub = invalid
    m.startAt = 0
    m.goingTo = invalid
    m.broken = false
    m.closed = false
    initControls()
    initTogether()
end sub

sub onActive()
    if m.version > 0 then return
    p = m.top.params
    m.id = p.id
    m.live = p.live = true
    m.video.setFocus(true)
    if m.live
        loadChannels()
        tune()
    else
        m.startAt = Val(p.start) / 10000000#
        api("GET", "/Items/" + m.id + "?userId=" + m.global.userId, "onItem")
        api("GET", "/MediaSegments/" + m.id, "onSegments")
        beginTogether(p.party = true)
        request()
        showControls()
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
        "MaxStreamingBitrate": maxBitrate()
        "DirectPlayProfiles": [{ "Container": "mp4,m4v,mov,mkv", "Type": "Video", "VideoCodec": video, "AudioCodec": audio }]
        "TranscodingProfiles": [hlsMp4, hlsTs]
        "CodecProfiles": limits
        "ContainerProfiles": []
        "SubtitleProfiles": [{ "Format": "srt", "Method": "External" }, { "Format": "pgssub", "Method": "Encode" }, { "Format": "dvdsub", "Method": "Encode" }]
    }
end function

' Asks the server how to play this with the chosen audio, subtitles and quality
sub request()
    m.version = m.version + 1
    m.note.text = ""
    m.broken = false
    at = partyTarget()
    if at <> invalid then m.startAt = at ' open it where the others are
    body = {
        "UserId": m.global.userId
        "DeviceProfile": profile()
        "MaxStreamingBitrate": maxBitrate()
        "EnableDirectPlay": not m.convert and not m.live
        "EnableDirectStream": not m.live
        "EnableTranscoding": true
        "AllowVideoStreamCopy": true
        "AllowAudioStreamCopy": true
        "AutoOpenLiveStream": true
    }
    if not m.live
        ' Jellyfin ignores the choice of tracks without the id of the file
        source = m.id
        if m.plan <> invalid then source = m.plan.source.Id
        if m.audio <> invalid
            body["AudioStreamIndex"] = m.audio
            body["MediaSourceId"] = source
        end if
        if m.sub <> invalid
            body["SubtitleStreamIndex"] = m.sub
            body["MediaSourceId"] = source
        else if setting("subs") = "off"
            body["SubtitleStreamIndex"] = -1
            body["MediaSourceId"] = source
        end if
    end if
    api("POST", "/Items/" + m.id + "/PlaybackInfo?userId=" + m.global.userId, "onPlan", body, { version: m.version })
end sub

' Other audio, quality or drawn-in subtitles need a new stream, from the same spot
sub reload()
    m.startAt = position()
    m.goingTo = invalid
    request()
end sub

sub onPlan(event as object)
    r = event.getData()
    if event.getRoSGNode().context.version <> m.version
        ' too late: somebody already asked for something else
        if r.ok and has(r.json, "MediaSources") and r.json.MediaSources.count() > 0 then closeStream({ source: r.json.MediaSources[0], session: str0(r.json.PlaySessionId), method: "Transcode" })
        return
    end if
    if not r.ok or not has(r.json, "MediaSources") or r.json.MediaSources.count() = 0
        fail("The server could not start this.")
        return
    end if
    src = r.json.MediaSources[0]
    if not m.live
        if m.audio = invalid and src.DefaultAudioStreamIndex <> invalid then m.audio = src.DefaultAudioStreamIndex
        if m.sub = invalid
            m.sub = startingSub(src)
            burned = -1
            if src.DefaultSubtitleStreamIndex <> invalid then burned = src.DefaultSubtitleStreamIndex
            if m.sub <> burned and isBurned(src, burned)
                closeStream({ source: src, session: str0(r.json.PlaySessionId), method: "Transcode" })
                request() ' the server was about to draw a different track into the picture
                return
            end if
        end if
    end if
    direct = src.SupportsDirectPlay = true and str0(src.TranscodingUrl) = "" and not m.live
    if direct and not m.convert and not playsFirstAudio(src)
        m.convert = true ' Roku would play the file's first audio track; the server can send the right one
        request()
        return
    end if
    old = m.plan
    m.plan = { source: src, session: str0(r.json.PlaySessionId), method: "DirectPlay" }
    if old <> invalid and old.session <> m.plan.session then closeStream(old)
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
        if isText(s) and str0(s.DeliveryUrl) <> ""
            lang = str0(s.Language)
            if lang = "" then lang = "und"
            t = { "TrackName": subtitleUrl(s), "Language": lang, "Description": str0(s.DisplayTitle) }
            tracks.push(t)
            if s.Index = m.sub then c.SubtitleConfig = t
        end if
    end for
    if tracks.count() > 0 then c.SubtitleTracks = tracks
    if not m.live and m.startAt > 0 then c.PlayStart = Int(m.startAt)
    openedTogether()
    m.video.content = c
    m.video.control = "play"
    if not m.live
        applySubtitle()
        api("POST", "/Sessions/Playing", "", progress())
        m.tick.control = "start"
        if m.osd.visible then actions()
    end if
end sub

function playsFirstAudio(src as object) as boolean
    a = streams(src, "Audio")
    if a.count() < 2 or m.audio = invalid then return true
    return a[0].Index = m.audio
end function

sub fail(text as string)
    m.broken = true
    m.note.text = text + " Press OK to try again, or Back to leave."
    if m.live then m.note.text = text + " Press Back."
    if m.menu.visible then closeMenu()
    m.video.setFocus(true)
end sub

' ---------- movies and episodes ----------
sub onItem(event as object)
    r = event.getData()
    if not r.ok or r.json = invalid then return
    m.item = r.json
    m.name.text = str0(m.item.Name)
    if m.video.content <> invalid then titles(m.video.content)
    if m.item.Type <> "Episode" then return
    m.name.text = str0(m.item.SeriesName)
    m.episode.text = episodeCode(m.item) + "  " + str0(m.item.Name)
    if str0(m.item.SeriesId) = "" then return
    show = "/Shows/" + m.item.SeriesId + "/Episodes?userId=" + m.global.userId
    api("GET", show + "&startItemId=" + m.id + "&limit=2", "onNextEpisode")
    if str0(m.item.SeasonId) <> "" then api("GET", show + "&seasonId=" + m.item.SeasonId, "onSeason")
end sub

sub titles(c as object)
    c.title = str0(m.item.Name)
    if m.item.Type = "Episode" then c.title = str0(m.item.SeriesName) + "  " + episodeCode(m.item) + "  " + c.title
end sub

sub onNextEpisode(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") and r.json.Items.count() > 1 then m.nextId = r.json.Items[1].Id
    if m.osd.visible then actions()
end sub

sub onSeason(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") then m.episodes = r.json.Items
    if m.osd.visible then actions()
end sub

sub onSegments(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") then m.segments = r.json.Items
end sub

sub onPosition()
    if m.live then return
    t = m.video.position
    if m.goingTo <> invalid and m.video.state = "playing" and Abs(t - m.goingTo) < 15 then m.goingTo = invalid
    movedTogether()
    paintTime()
    if m.goingTo <> invalid then return
    found = invalid
    for each s in m.segments
        if t >= num0(s.StartTicks) / 10000000# and t < num0(s.EndTicks) / 10000000# - 1 and m.skipped[str0(s.StartTicks)] = invalid then found = s
    end for
    ' no credits marked: offer the next episode in the last 45 seconds
    if found = invalid and m.nextId <> "" and total() > 60 and t > total() - 45 and t < total() - 2 and m.skipped["end"] = invalid then found = { Type: "Outro", StartTicks: "end", EndTicks: total() * 10000000# }
    if found <> invalid and m.seg = invalid
        names = { "Intro": "Skip Intro", "Recap": "Skip Recap", "Preview": "Skip Preview", "Commercial": "Skip Ad", "Outro": "Skip Credits" }
        label = names[str0(found.Type)]
        if label = invalid then return
        if found.Type = "Outro" and m.nextId <> "" then label = "Next Episode"
        m.seg = found
        m.skip.buttons = [label]
        m.skip.visible = true
        if not m.osd.visible and not m.menu.visible then m.skip.setFocus(true)
    else if found = invalid and m.seg <> invalid
        closeSkip(false)
    end if
end sub

' "forGood": don't offer this one again
sub closeSkip(forGood as boolean)
    if m.seg <> invalid and forGood then m.skipped[str0(m.seg.StartTicks)] = true
    m.seg = invalid
    had = m.skip.hasFocus()
    m.skip.visible = false
    if had then m.video.setFocus(true)
end sub

sub onSkip()
    s = m.seg
    if s = invalid then return
    closeSkip(true)
    if s.Type = "Outro" and m.nextId <> ""
        playItem(m.nextId)
    else
        seekTo(num0(s.EndTicks) / 10000000#)
    end if
end sub

' ---------- play, pause and jump: through the party when there is one ----------
sub toggle()
    if m.plan = invalid then return
    if not partyToggle()
        if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
    end if
end sub

sub seekTo(t as double)
    if m.plan = invalid then return
    if t < 0 then t = 0
    if not partySeek(t) then jumpTo(t)
end sub

sub jumpTo(t as double)
    m.goingTo = t
    m.video.seek = t
    paintTime()
end sub

sub playItem(id as string)
    if partyItem(id) then return ' the party moves everyone, this TV too
    openItem(id)
end sub

sub openItem(id as string)
    finish()
    m.top.open = { screen: "PlayerScreen", params: { id: id, start: "0" }, replace: true }
end sub

sub leave()
    finish()
    m.top.done = true
end sub

function progress() as object
    o = { "ItemId": m.id, "MediaSourceId": m.plan.source.Id, "PlaySessionId": m.plan.session, "IsPaused": m.video.state = "paused", "PlayMethod": m.plan.method, "CanSeek": true }
    if m.audio <> invalid then o["AudioStreamIndex"] = m.audio
    if m.sub <> invalid then o["SubtitleStreamIndex"] = m.sub
    ticks& = position() * 10000000# ' not started yet: the resume point
    o["PositionTicks"] = ticks& ' a dotted key would be sent in lowercase
    return o
end function

sub report()
    if m.plan <> invalid then api("POST", "/Sessions/Playing/Progress", "", progress())
end sub

sub onState()
    s = m.video.state
    if m.closed then return
    if s = "finished"
        if m.live
            tune()
        else if partyQueued()
            partyEnded() ' the server opens it for everyone
        else if m.nextId <> ""
            playItem(m.nextId)
        else if not partyEnded()
            leave()
        end if
    else if s = "error"
        if not m.live and not m.convert and m.plan <> invalid and m.plan.method = "DirectPlay"
            ' the file looked playable but was not: let the server repackage it
            m.convert = true
            reload()
        else
            fail("Playback stopped.")
        end if
    else if s = "playing"
        m.note.text = ""
        if m.live then m.hide.control = "start"
    else if s = "paused" and not m.live
        report()
    end if
    if not m.live
        syncTogether()
        if m.osd.visible then actions()
        paintTime()
    end if
end sub

sub onHide()
    if m.live
        hideInfo()
    else if m.menu.visible or m.scrub <> invalid or isStopped() or m.broken
        m.hide.control = "start"
    else
        hideControls()
    end if
end sub

' Runs once when leaving: tell the server where we stopped and free the stream
sub finish()
    if m.closed then return
    m.closed = true
    for each t in [m.tick, m.hide, m.settle, m.held, m.jump]
        t.control = "stop"
    end for
    m.version = m.version + 1
    if m.plan <> invalid
        p = m.plan
        if not m.live then api("POST", "/Sessions/Playing/Stopped", "", progress())
        closeStream(p)
        m.plan = invalid
    end if
    endTogether()
    restoreCaptions()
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
    request()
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
    if not m.live
        if press and m.seg <> invalid and m.skip.hasFocus() and key = "back"
            closeSkip(true) ' "keep watching"
            return true
        end if
        return movieKey(key, press)
    end if
    if not press then return false
    if key = "back"
        leave()
    else if key = "down" or key = "channelup"
        zap(1)
    else if key = "up" or key = "channeldown"
        zap(-1)
    else if key = "OK"
        if m.info.visible then m.info.visible = false else showInfo()
    else if key = "play"
        if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
    end if
    return true
end function
