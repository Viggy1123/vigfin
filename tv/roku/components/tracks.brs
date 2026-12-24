' Subtitles, audio and quality. "Off" still shows the English lines for foreign dialogue when the video has them
' (a "forced" track). That track is what Off means, so it isn't listed by itself. Same rules as the web version.

function setting(key as string) as string
    return CreateObject("roRegistrySection", "vigfin").Read(key)
end function

sub remember(key as string, value as string)
    reg = CreateObject("roRegistrySection", "vigfin")
    if value = "" then reg.Delete(key) else reg.Write(key, value)
    reg.Flush()
end sub

function streams(src as object, kind as string) as object
    out = []
    if src.MediaStreams = invalid then return out
    for each s in src.MediaStreams
        if s.Type = kind then out.push(s)
    end for
    return out
end function

' Many files say so in the track's name instead of setting the flag
function isForced(s as object) as boolean
    if s.IsForced = true then return true
    name = str0(s.Title) + " " + str0(s.DisplayTitle)
    if CreateObject("roRegex", "\b(non|not)[- ]?forced\b", "i").IsMatch(name) then return false
    return CreateObject("roRegex", "\bforced\b|foreign (parts|dialog|audio)", "i").IsMatch(name)
end function

function isEnglish(s as object) as boolean
    l = LCase(str0(s.Language))
    return l = "en" or l = "eng" or Left(l, 3) = "en-"
end function

' The others are pictures, which the server has to draw into the video
function isText(s as object) as boolean
    return str0(s.DeliveryMethod) = "External"
end function

function offTrack(src as object) as integer
    spare = -1
    for each s in streams(src, "Subtitle")
        if isForced(s) and isText(s)
            if isEnglish(s) then return s.Index
            l = LCase(str0(s.Language))
            if spare = -1 and (l = "" or l = "und") then spare = s.Index
        end if
    end for
    return spare
end function

function trackOf(src as object, index as integer) as object
    for each s in streams(src, "Subtitle")
        if s.Index = index then return s
    end for
    return invalid
end function

function isBurned(src as object, index as integer) as boolean
    s = trackOf(src, index)
    return s <> invalid and not isText(s)
end function

' The remembered language, else what Jellyfin picked, else off. Never a forced track in another language.
function startingSub(src as object) as integer
    kept = setting("subs")
    if kept = "off" then return offTrack(src)
    picked = -1
    if src.DefaultSubtitleStreamIndex <> invalid then picked = src.DefaultSubtitleStreamIndex
    serverPick = -1
    for each s in streams(src, "Subtitle")
        if not isForced(s)
            if kept <> "" and kept <> "on" and isText(s) and str0(s.Language) = kept then return s.Index
            if s.Index = picked then serverPick = picked
        end if
    end for
    if serverPick >= 0 then return serverPick
    return offTrack(src)
end function

' Jellyfin's own label without the file details, unless two tracks need them to be told apart
function shortLabel(s as object) as string
    full = str0(s.DisplayTitle)
    noise = CreateObject("roRegex", "^(subrip|srt|ass|ssa|webvtt|vtt|mov_text|ttml|external|default|forced)$", "i")
    parts = []
    for each p in full.Split(" - ")
        if not noise.IsMatch(p.Trim()) then parts.push(p)
    end for
    if parts.count() > 0 and parts[0] <> "" then return parts.Join(" - ")
    if full <> "" then return full
    if str0(s.Language) <> "" then return s.Language
    return "Track " + str0(s.Index)
end function

function trackLabel(s as object, all as object) as string
    name = shortLabel(s)
    label = name
    for i = 0 to all.count() - 1 ' not "for each": the caller is already going through this list that way
        o = all[i]
        if o.Index <> s.Index and shortLabel(o) = name and isForced(o) = isForced(s) and str0(s.DisplayTitle) <> "" then label = s.DisplayTitle
    end for
    if s.Type = "Subtitle" and isForced(s) then label = label + " (foreign parts only)"
    return label
end function

sub subtitleChoices(list as object)
    if m.plan = invalid then return
    src = m.plan.source
    off = offTrack(src)
    list.push({ label: "Off", on: m.sub = -1 or m.sub = off })
    m.choices.push(-1)
    all = streams(src, "Subtitle")
    for each s in all
        if s.Index <> off and not (isForced(s) and isEnglish(s) and isText(s))
            list.push({ label: trackLabel(s, all), on: s.Index = m.sub })
            m.choices.push(s.Index)
        end if
    end for
end sub

sub pickSubtitle(index as integer)
    src = m.plan.source
    if index = -1 then index = offTrack(src)
    if index = m.sub then return
    s = trackOf(src, index)
    if s = invalid or isForced(s)
        remember("subs", "off")
    else if str0(s.Language) = ""
        remember("subs", "on")
    else
        remember("subs", s.Language)
    end if
    redraw = isBurned(src, index) or isBurned(src, m.sub)
    m.sub = index
    if redraw then reload() else applySubtitle()
end sub

function subtitleUrl(s as object) as string
    if Left(s.DeliveryUrl, 4) = "http" then return s.DeliveryUrl
    return m.global.server + "/jf" + s.DeliveryUrl
end function

' Turns on the chosen track. Roku fills in its list of tracks a moment after the video opens, so this runs again then.
sub applySubtitle()
    if m.plan = invalid or m.live then return
    ' this switch belongs to the whole Roku, so it goes back to how it was when the player closes
    if m.captionsWere = invalid then m.captionsWere = m.video.globalCaptionMode
    s = trackOf(m.plan.source, m.sub)
    if s = invalid or not isText(s) or str0(s.DeliveryUrl) = ""
        m.video.globalCaptionMode = "Off"
        m.video.subtitleTrack = ""
        return
    end if
    want = subtitleUrl(s)
    found = want
    if m.video.availableSubtitleTracks <> invalid
        for each t in m.video.availableSubtitleTracks
            if Instr(1, str0(t.TrackName), want) > 0 then found = t.TrackName ' Roku puts its own text around the address
        end for
    end if
    m.video.globalCaptionMode = "On"
    m.video.subtitleTrack = found
end sub

sub restoreCaptions()
    if m.captionsWere <> invalid then m.video.globalCaptionMode = m.captionsWere
    m.captionsWere = invalid
end sub

sub audioChoices(list as object)
    if m.plan = invalid then return
    all = streams(m.plan.source, "Audio")
    for each s in all
        list.push({ label: trackLabel(s, all), on: s.Index = m.audio })
        m.choices.push(s.Index)
    end for
end sub

sub pickAudio(index as integer)
    if index = m.audio then return
    m.audio = index
    reload()
end sub

sub qualityChoices(list as object)
    now = Int(Val(setting("quality")))
    for each mbps in [0, 60, 40, 20, 15, 10, 8, 6, 4, 3, 2, 1]
        label = mbps.ToStr() + " Mbps"
        if mbps = 0 then label = "Original"
        list.push({ label: label, on: mbps = now })
        m.choices.push(mbps)
    end for
end sub

function maxBitrate() as integer
    mbps = Int(Val(setting("quality")))
    if mbps <= 0 then return 120000000
    return mbps * 1000000
end function

sub pickQuality(mbps as integer)
    if mbps = Int(Val(setting("quality"))) then return
    if mbps = 0 then remember("quality", "") else remember("quality", mbps.ToStr())
    reload()
end sub
