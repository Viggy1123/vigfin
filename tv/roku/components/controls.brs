' The controls over a movie or episode: time bar with preview pictures, and the row of buttons.
' Left and right move along the bar, down reaches the buttons.

sub initControls()
    for each id in ["osd", "ends", "name", "episode", "timeNow", "timeLeft", "track", "fill", "dot", "preview", "previewEdge", "previewClip", "sheet", "acts", "held", "jump", "menu"]
        m[id] = m.top.findNode(id)
    end for
    m.acts.observeField("selected", "onAct")
    m.acts.observeField("index", "showControls")
    m.held.observeField("fire", "onHeld")
    m.jump.observeField("fire", "commit")
    m.menu.observeField("selected", "onChoice")
    m.menu.observeField("closed", "closeMenu")
    m.scrub = invalid
    m.holding = 0
    m.does = []
    m.episodes = []
    m.menuKind = ""
end sub

function total() as double
    if m.video.duration > 0 then return m.video.duration
    if m.item <> invalid then return num0(m.item.RunTimeTicks) / 10000000#
    return 0
end function

' Where the video is; after a jump that is where it is going, until it gets there
function position() as double
    if m.goingTo <> invalid then return m.goingTo
    if m.video.position <= 0 then return m.startAt
    return m.video.position
end function

' The video counts as stopped for the person watching, also while a party is about to start
function isStopped() as boolean
    if partyOn() then return m.party.state.phase = "paused"
    return m.video.state = "paused"
end function

sub showControls()
    if m.live then return
    if not m.osd.visible
        m.osd.visible = true
        m.skip.translation = [1540, 640]
        actions()
    end if
    paintTime()
    m.hide.control = "stop"
    m.hide.control = "start"
end sub

sub hideControls()
    m.hide.control = "stop"
    m.osd.visible = false
    m.skip.translation = [1540, 880]
    if m.menu.visible then return
    if m.seg <> invalid then m.skip.setFocus(true) else m.video.setFocus(true)
end sub

sub actions()
    list = []
    m.does = []
    if isStopped() then add(list, "Play", "toggle") else add(list, "Pause", "toggle")
    if m.nextId <> "" then add(list, "Next episode", "next")
    add(list, "Party", "party")
    if m.episodes.count() > 1 then add(list, "Episodes", "episodes")
    add(list, "Subtitles", "subs")
    if m.plan <> invalid and streams(m.plan.source, "Audio").count() > 1 then add(list, "Audio", "audio")
    add(list, "Quality", "quality")
    add(list, "From start", "restart")
    if list.Join("|") <> m.acts.buttons.Join("|") then m.acts.buttons = list
end sub

sub add(list as object, label as string, what as string)
    list.push(label)
    m.does.push(what)
end sub

sub onAct()
    what = m.does[m.acts.selected]
    showControls()
    if what = "toggle"
        toggle()
    else if what = "next"
        playItem(m.nextId)
    else if what = "restart"
        seekTo(0)
    else
        openMenu(what)
    end if
end sub

sub paintTime()
    if not m.osd.visible then return
    t = position()
    if m.scrub <> invalid then t = m.scrub
    all = total()
    part = 0
    if all > 0 then part = t / all
    if part > 1 then part = 1
    m.timeNow.text = clockTime(t)
    m.timeLeft.text = "-" + clockTime(all - t)
    m.fill.width = 1420 * part
    m.dot.translation = [245 + 1420 * part, 872]
    now = CreateObject("roDateTime")
    now.ToLocalTime()
    text = timeText(now)
    if all > 0 and not isStopped()
        now.FromSeconds(now.AsSeconds() + Int(all - t))
        text = text + "   Ends at " + timeText(now)
    end if
    m.ends.text = text
    if m.scrub = invalid then m.preview.visible = false else showPreview(t, part)
end sub

' The server keeps one small picture for every few seconds of video, many to a sheet
sub showPreview(t as double, part as double)
    if m.item = invalid or m.plan = invalid or not has(m.item, "Trickplay") then return
    sizes = m.item.Trickplay[m.plan.source.Id]
    if sizes = invalid then return
    best = invalid
    for each key in sizes
        if best = invalid or Abs(sizes[key].Width - 320) < Abs(best.Width - 320) then best = sizes[key]
    end for
    if best = invalid or num0(best.Interval) <= 0 then return
    n = Int(t * 1000 / best.Interval)
    if n > best.ThumbnailCount - 1 then n = best.ThumbnailCount - 1
    if n < 0 then return
    each1 = best.TileWidth * best.TileHeight
    i = n mod each1
    uri = m.global.server + "/jf/Videos/" + m.id + "/Trickplay/" + str0(best.Width) + "/" + (n \ each1).ToStr() + ".jpg?MediaSourceId=" + m.plan.source.Id + "&ApiKey=" + m.global.token
    if m.sheet.uri <> uri
        m.sheet.width = best.Width * best.TileWidth
        m.sheet.height = best.Height * best.TileHeight
        m.sheet.uri = uri
        m.previewClip.clippingRect = [0, 0, best.Width, best.Height]
        m.previewEdge.width = best.Width + 8
        m.previewEdge.height = best.Height + 8
    end if
    m.sheet.translation = [-(i mod best.TileWidth) * best.Width, -(i \ best.TileWidth) * best.Height]
    x = 250 + 1420 * part - best.Width / 2
    if x < 90 then x = 90
    if x > 1830 - best.Width then x = 1830 - best.Width
    m.preview.translation = [x, 850 - best.Height]
    m.preview.visible = true
end sub

' ---------- moving along the bar ----------
' Each press moves the marker, holding speeds it up. The video jumps once the pressing stops.
sub nudge(d as integer)
    if m.scrub = invalid then m.scrub = position()
    m.holding = m.holding + 1
    size = 10
    if m.holding > 25
        size = 60
    else if m.holding > 8
        size = 30
    end if
    t = m.scrub + d * size
    if t > total() - 1 then t = total() - 1
    if t < 0 then t = 0
    m.scrub = t
    m.jump.control = "stop"
    m.jump.control = "start"
    showControls()
end sub

sub hold(d as integer)
    m.holding = 0
    m.heldBy = d
    nudge(d)
    m.held.control = "start"
end sub

sub onHeld()
    nudge(m.heldBy)
end sub

sub commit()
    m.held.control = "stop"
    m.jump.control = "stop"
    if m.scrub = invalid then return
    t = m.scrub
    m.scrub = invalid
    seekTo(t)
    showControls()
end sub

sub cancelScrub()
    m.held.control = "stop"
    m.jump.control = "stop"
    m.scrub = invalid
    paintTime()
end sub

' ---------- menus ----------
sub openMenu(kind as string)
    list = []
    m.choices = []
    title = ""
    if kind = "subs"
        title = "Subtitles"
        subtitleChoices(list)
    else if kind = "audio"
        title = "Audio"
        audioChoices(list)
    else if kind = "quality"
        title = "Quality"
        qualityChoices(list)
    else if kind = "episodes"
        title = "Season " + str0(m.item.ParentIndexNumber)
        for each e in m.episodes
            list.push({ label: str0(e.IndexNumber) + ". " + str0(e.Name), on: e.Id = m.id })
            m.choices.push(e.Id)
        end for
    else if kind = "party"
        title = "Watch party"
        if partyOn() then title = "Party code " + m.party.info.code
        partyChoices(list)
    else if kind = "react"
        title = "React"
        reactionChoices(list)
    end if
    m.menuKind = kind
    m.menu.title = title
    m.menu.options = list
    m.menu.visible = true
    m.menu.setFocus(true)
end sub

sub closeMenu()
    m.menu.visible = false
    m.menuKind = ""
    if m.osd.visible
        m.acts.setFocus(true)
        showControls()
    else
        hideControls()
    end if
end sub

sub onChoice()
    kind = m.menuKind
    c = m.choices[m.menu.selected]
    closeMenu()
    if c = invalid then return
    if kind = "subs"
        pickSubtitle(c)
    else if kind = "audio"
        pickAudio(c)
    else if kind = "quality"
        pickQuality(c)
    else if kind = "episodes"
        if c <> m.id then playItem(c)
    else if kind = "party"
        partyChoice(c)
    else if kind = "react"
        m.party.ask = { act: "send", msg: { t: "react", e: c } }
    end if
end sub

' ---------- the remote ----------
function movieKey(key as string, press as boolean) as boolean
    if not press
        ' the finger is off left or right: jump soon, unless another press follows
        m.held.control = "stop"
        return false
    end if
    if key = "back"
        if m.scrub <> invalid
            cancelScrub()
        else if m.osd.visible and not isStopped() and m.note.text = ""
            hideControls()
        else
            leave()
        end if
    else if m.broken
        if key = "OK" then request()
    else if key = "play"
        toggle()
        showControls()
    else if key = "OK"
        if m.scrub <> invalid
            commit()
        else
            toggle()
            showControls()
        end if
    else if key = "left" or key = "rewind"
        hold(-1)
    else if key = "right" or key = "fastforward"
        hold(1)
    else if key = "replay"
        seekTo(position() - 10)
        showControls()
    else if key = "options"
        openMenu("subs")
    else if key = "down" or key = "up"
        fresh = not m.osd.visible
        showControls()
        if m.acts.hasFocus() and key = "up"
            m.video.setFocus(true)
        else if fresh or key = "down"
            m.acts.setFocus(true)
        else if m.seg <> invalid
            m.skip.setFocus(true)
        end if
    end if
    return true
end function
