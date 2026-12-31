sub init()
    for each id in ["invite", "code", "banner", "bannerBack", "bannerText", "lines", "clean", "quiet"]
        m[id] = m.top.findNode(id)
    end for
    m.code.font = "font:LargeBoldSystemFont"
    m.code.font.size = 84
    m.party = m.global.party
    m.emoji = { "😂": 0, "❤️": 1, "😱": 2, "👏": 3, "😢": 4, "🔥": 5, "🍿": 6, "👎": 7 }
    m.notice = ""
    m.list = []
    m.span = CreateObject("roTimespan")
    m.clean.observeField("fire", "tidy")
    m.quiet.observeField("fire", "onQuiet")
end sub

sub paint()
    on = m.top.shown
    s = m.party.state
    c = m.party.info.code
    m.invite.visible = on and s.started = false
    if on then m.code.text = Left(c, 3) + " " + Mid(c, 4)
    text = m.notice
    if text = "" and on then text = waitingText(s)
    m.banner.visible = text <> ""
    if text <> ""
        m.bannerText.text = text
        w = m.bannerText.boundingRect().width + 64
        m.bannerBack.width = w
        m.banner.translation = [(1920 - w) / 2, 60]
    end if
    if not on and m.list.count() > 0
        m.list = []
        drawLines()
    end if
end sub

' What the group is waiting for, if anything
function waitingText(s as object) as string
    if m.party.status = "lost" then return "Reconnecting to the party"
    slow = []
    here = 0
    for each p in m.party.members
        if p.online then here = here + 1
        if p.id <> m.party.me
            for each id in s.waitingFor
                if id = p.id and not among(slow, p.name) then slow.push(p.name)
            end for
        end if
    end for
    if s.phase = "waiting" and slow.count() > 0 then return "Waiting for " + nameList(slow)
    if m.party.info.startsAt <> invalid then return "The party starts by itself at the planned time"
    if s.phase = "paused" and s.started = false
        if slow.count() > 0 then return nameList(slow) + " still loading"
        if here > 1 then return "Everyone is ready. Press play to start"
    end if
    return ""
end function

function among(list as object, name as string) as boolean
    for each x in list
        if x = name then return true
    end for
    return false
end function

sub onSay()
    m.notice = m.top.say
    m.quiet.control = "stop"
    m.quiet.control = "start"
    paint()
end sub

sub onQuiet()
    m.notice = ""
    paint()
end sub

sub onEvent()
    x = m.top.event
    if x.t = "react"
        ' people can pick any emoji, and Roku only has pictures of the usual ones
        what = ""
        if m.emoji[x.e] = invalid then what = "sent a reaction"
        show({ name: x.name, text: what, icon: m.emoji[x.e], lasts: 4000 })
    else if x.entry.text <> invalid
        show({ name: x.entry.name, text: x.entry.text, lasts: 8000 })
    else
        text = happened(x.entry)
        if text <> "" then show({ name: "", text: text, lasts: 3500 })
    end if
end sub

function happened(e as object) as string
    n = e.name
    at = 0
    if e.n <> invalid then at = e.n
    if e.ev = "join" then return n + " joined"
    if e.ev = "leave" then return n + " left"
    if e.ev = "lost" then return n + " lost connection"
    if e.ev = "kick" then return n + " was removed"
    if e.ev = "host" then return n + " is now the host"
    if e.ev = "play" then return n + " pressed play"
    if e.ev = "pause" then return n + " paused at " + clockTime(at)
    if e.ev = "seek" then return n + " jumped to " + clockTime(at)
    if e.ev = "rate" and at <> 1 then return n + " changed the speed. Roku can't, so it will skip now and then"
    if e.ev = "item" then return n + " changed what's playing"
    if e.ev = "without" then return "Went on without " + n + ", who will catch up"
    if e.ev = "slow" then return n + "'s connection is slow, so the party no longer waits for it"
    if e.ev = "end" then return "The end"
    if e.ev = "queue" then return n + " added to what comes next"
    if e.ev = "voice" then return n + " joined the voice chat"
    if e.ev = "auto" then return "It's time. Enjoy!"
    if e.ev = "settings" then return n + " changed the party settings"
    return ""
end function

sub show(line as object)
    line.until = m.span.TotalMilliseconds() + line.lasts
    m.list.push(line)
    if m.list.count() > 5 then m.list.shift()
    drawLines()
    m.clean.control = "start"
end sub

sub tidy()
    t = m.span.TotalMilliseconds()
    kept = []
    for each x in m.list
        if x.until > t then kept.push(x)
    end for
    if kept.count() = m.list.count() then return
    m.list = kept
    if kept.count() = 0 then m.clean.control = "stop"
    drawLines()
end sub

sub drawLines()
    m.lines.removeChildrenIndex(m.lines.getChildCount(), 0)
    y = 0
    for each x in m.list
        g = m.lines.createChild("Group")
        g.translation = [0, y]
        back = g.createChild("Rectangle")
        back.color = "#101015CC"
        w = 24
        if x.icon <> invalid
            pic = g.createChild("Poster")
            pic.uri = "pkg:/images/react" + x.icon.ToStr() + ".png"
            pic.width = 64
            pic.height = 64
            pic.translation = [16, 8]
            w = 96
        end if
        if x.name <> ""
            who = g.createChild("Label")
            who.font = "font:SmallBoldSystemFont"
            who.color = "#B79CFF"
            who.text = x.name
            who.translation = [w, 12]
            if x.icon <> invalid then who.translation = [w, 24]
            w = w + who.boundingRect().width + 16
        end if
        h = 60
        if x.text <> ""
            said = g.createChild("Label")
            said.font = "font:SmallSystemFont"
            said.color = "#F4F4F6"
            said.text = x.text
            said.translation = [w, 12]
            if said.boundingRect().width > 760 - w
                said.width = 760 - w
                said.wrap = true
                said.maxLines = 3
            end if
            size = said.boundingRect()
            w = w + size.width + 8
            if size.height + 24 > h then h = size.height + 24
        end if
        if x.icon <> invalid then h = 80
        back.width = w + 16
        back.height = h
        y = y + h + 10
    end for
end sub
