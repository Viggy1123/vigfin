' Watch parties in the player: keeps this Roku where the party is, and sends play, pause and jumps to everyone.
' Roku can't play slightly faster or slower to catch up, so it jumps a little ahead and waits for the others to get there.

sub initTogether()
    m.party = m.global.party
    m.partyView = m.top.findNode("partyView")
    m.sync = m.top.findNode("sync")
    m.start = m.top.findNode("start")
    m.sync.observeField("fire", "syncTogether")
    m.start.observeField("fire", "syncTogether")
    m.starting = false
    m.loaded = false
    m.epoch = -2
    m.fixes = 0
    m.fixAt = -100000
    m.stalledAt = -1
    m.catching = true
    m.backoff = 0
    m.lag = 1.5 ' seconds a jump takes here, learned as it goes
    m.jumpedAt = -1
    m.ahead = false
    m.seenAt = 0
    m.seenPosition = 0
    m.fresh = false
    m.told = { s: "", epoch: -2, at: 0 }
    m.span = CreateObject("roTimespan")
end sub

' This video is what the party watches
function partyOn() as boolean
    return not m.live and (m.party.status = "on" or m.party.status = "lost") and m.party.state.item = m.id
end function

sub beginTogether(create as boolean)
    m.party.observeField("state", "onParty")
    m.party.observeField("status", "onParty")
    m.party.observeField("over", "onPartyOver")
    m.party.observeField("event", "onPartyEvent")
    m.party.observeField("members", "paintParty")
    if create then startParty()
    onParty()
end sub

sub endTogether()
    m.sync.control = "stop"
    m.start.control = "stop"
    for each f in ["state", "status", "over", "event", "members"]
        m.party.unobserveField(f)
    end for
    if partyOn() then m.party.ask = { act: "watching", on: false }
end sub

sub startParty()
    m.starting = true
    m.party.ask = { act: "create", item: m.id, seconds: position() }
end sub

sub onParty()
    if m.closed then return
    if partyOn()
        m.starting = false
        m.party.ask = { act: "watching", on: true }
        m.sync.control = "start"
        syncTogether()
    else
        m.sync.control = "stop"
        item = str0(m.party.state.item)
        ' the party moved on to another video: follow it
        if m.wasOn = true and item <> "" and m.party.status <> "off"
            openItem(item)
            return
        end if
    end if
    m.wasOn = partyOn()
    paintParty()
    if m.osd.visible
        actions()
        paintTime()
    end if
end sub

sub onPartyOver()
    m.starting = false
    m.partyView.say = m.party.over
end sub

sub onPartyEvent()
    if partyOn() then m.partyView.event = m.party.event
end sub

sub paintParty()
    on = partyOn()
    m.partyView.visible = true
    m.partyView.shown = on
end sub

' ---------- what the person does; false means "not in a party, do it yourself" ----------
function mayControl() as boolean
    i = m.party.info
    if m.party.status <> "on"
        m.partyView.say = "Reconnecting to the party. Try again in a moment"
        return false
    end if
    if i.hostOnly <> true or i.host = m.global.userId then return true
    name = "the host"
    for each p in m.party.members
        if p.user = i.host then name = p.name
    end for
    m.partyView.say = "Only " + name + " can control this party"
    return false
end function

function partyToggle() as boolean
    if not partyOn() then return false
    if mayControl()
        if m.party.state.phase = "paused"
            m.party.ask = { act: "control", msg: { t: "play" } }
        else
            m.video.control = "pause"
            m.party.ask = { act: "control", msg: { "t": "pause", "pos": seenNow() } }
        end if
    end if
    return true
end function

function partySeek(t as double) as boolean
    if not partyOn() then return false
    if mayControl()
        jumpTo(t)
        m.party.ask = { act: "control", msg: { "t": "seek", "pos": t } }
    end if
    return true
end function

function partyItem(id as string) as boolean
    if not partyOn() then return false
    if mayControl() then m.party.ask = { act: "control", msg: { t: "item", item: id, from: m.id } }
    return true
end function

' The party picked something to watch after this, which goes before the next episode
function partyQueued() as boolean
    return partyOn() and m.party.status = "on" and m.party.queue.count() > 0
end function

function partyEnded() as boolean
    if not partyOn() then return false
    m.party.ask = { act: "control", msg: { "t": "ended", "item": m.id, "pos": total() } }
    showControls()
    return true
end function

sub partyChoices(list as object)
    if partyOn()
        choice(list, "Send a reaction", "react")
        choice(list, "Leave party", "leave")
        if m.party.info.host = m.global.userId then choice(list, "End for everyone", "end")
    else
        choice(list, "Start a party from here", "start")
        choice(list, "Join with a code", "join")
    end if
end sub

sub choice(list as object, label as string, what as string)
    list.push({ label: label })
    m.choices.push(what)
end sub

sub partyChoice(what as string)
    if what = "start"
        m.video.control = "pause"
        startParty()
    else if what = "join"
        finish()
        m.top.open = { screen: "PartyScreen", params: {}, replace: true }
    else if what = "react"
        openMenu("react")
    else if what = "leave"
        m.party.ask = { act: "leave" }
    else if what = "end"
        m.party.ask = { act: "send", msg: { t: "end" } }
    end if
end sub

sub reactionChoices(list as object)
    all = [["😂", "Laugh"], ["❤️", "Love"], ["😱", "Shock"], ["👏", "Applause"], ["😢", "Sad"], ["🔥", "Fire"], ["🍿", "Popcorn"], ["👎", "Boo"]]
    for i = 0 to all.count() - 1
        list.push({ label: all[i][1], icon: "pkg:/images/react" + i.ToStr() + ".png" })
        m.choices.push(all[i][0])
    end for
end sub

' ---------- keeping in step ----------
function serverNow() as double
    return nowMs() + m.party.offset
end function

' Where the party is right now, in seconds, or invalid outside a party
function partyTarget() as dynamic
    if not partyOn() then return invalid
    s = m.party.state
    t = num0(s["pos"])
    since = (serverNow() - num0(s.at)) / 1000
    if s.phase = "playing" and since > 0 then t = t + since * num0(s.rate)
    return t
end function

' A new stream is opening
sub openedTogether()
    m.loaded = false
    m.fresh = false
    m.catching = true
    m.ahead = false
    m.stalledAt = -1
end sub

' Roku tells the position twice a second; in between it is worked out
sub movedTogether()
    m.seenPosition = m.video.position
    m.seenAt = m.span.TotalMilliseconds()
    if m.video.state = "playing" then m.fresh = true
end sub

function seenNow() as double
    if m.video.state <> "playing" or not m.fresh then return m.video.position
    since = (m.span.TotalMilliseconds() - m.seenAt) / 1000
    if since > 1 then since = 1
    return m.seenPosition + since
end function

sub tell(status as string)
    s = m.party.state
    if m.party.status <> "on"
        m.told = { s: "", epoch: -2, at: 0 }
        return
    end if
    t = m.span.TotalMilliseconds()
    if m.told.s = status and m.told.epoch = s.epoch
        ' again only when the party still seems to wait for this TV
        waited = false
        for each id in s.waitingFor
            if id = m.party.me then waited = true
        end for
        if not waited or t - m.told.at < 1000 then return
    end if
    m.told = { s: status, epoch: s.epoch, at: t }
    m.party.ask = { act: "send", msg: { "t": "status", "s": status, "epoch": s.epoch, "pos": m.video.position } }
end sub

sub syncTogether()
    if m.closed or not partyOn() then return
    s = m.party.state
    t = m.span.TotalMilliseconds()
    if m.plan = invalid
        tell("loading")
        return
    end if
    if s.epoch <> m.epoch
        m.epoch = s.epoch
        m.fixes = 0
        m.stalledAt = -1
        m.ahead = false
        m.backoff = 0
        m.start.control = "stop"
    end if
    v = m.video.state
    if v = "playing" or v = "paused" then m.loaded = true
    if not m.loaded
        tell("loading")
        return
    end if
    now = serverNow()
    if s.phase = "playing" and now >= s.at
        follow(s, v, t)
    else
        stand(s, v, t)
        if s.phase = "playing" then startIn((s.at - now) / 1000)
    end if
end sub

sub startIn(seconds as double)
    m.start.control = "stop"
    if seconds < 0.01 then seconds = 0.01
    m.start.duration = seconds
    m.start.control = "start"
end sub

' Paused, or waiting for the others: be stopped at the right spot
sub stand(s as object, v as string, t as integer)
    if v = "playing"
        m.video.control = "pause"
        return
    else if v <> "paused"
        tell("loading")
        return
    end if
    off = Abs(m.video.position - num0(s["pos"]))
    ' two tries only: some files can't be opened at every spot
    if off > 1 and m.fixes < 2 and s.epoch <> -1
        if t - m.fixAt > 1500
            m.fixes = m.fixes + 1
            m.fixAt = t
            m.fresh = false
            jumpTo(num0(s["pos"]))
        end if
        tell("loading")
        return
    end if
    m.goingTo = invalid
    m.catching = false
    tell("ready")
end sub

sub follow(s as object, v as string, t as integer)
    target = partyTarget()
    if total() > 0 and target >= total() - 0.5 then return ' the end is the player's business
    if v = "paused"
        early = m.video.position - target
        if m.ahead and early > 0.1 and early < 15
            startIn(early)
            tell("ready")
        else
            m.ahead = false
            m.video.control = "resume"
        end if
        return
    end if
    if v <> "playing"
        if m.stalledAt < 0 then m.stalledAt = t
        if m.catching
            tell("loading")
        else if t - m.stalledAt > 1100
            m.catching = true ' say it once; from here on it is catching up
            tell("buffering")
        end if
        return
    end if
    m.stalledAt = -1
    if m.jumpedAt >= 0
        took = (t - m.jumpedAt) / 1000
        if took > 8 then took = 8
        m.lag = m.lag * 0.4 + took * 0.6
        m.jumpedAt = -1
    end if
    if not m.fresh then return
    late = target - seenNow()
    if Abs(late) < 1.5
        m.catching = false
        tell("ready")
        if Abs(late) < 0.5 then m.backoff = 0
    else
        tell("loading")
    end if
    if late < -0.5 and late > -15
        ' ahead: stand still until the others are here
        m.ahead = true
        m.video.control = "pause"
        startIn(-late)
    else if Abs(late) > 0.9
        ' back off when jumping doesn't help, or a slow connection would never get to play at all
        rest = 2500 * 2 ^ m.backoff
        if rest > 30000 then rest = 30000
        if t - m.fixAt < rest then return
        m.fixAt = t
        m.backoff = m.backoff + 1
        m.catching = true
        m.fresh = false
        m.jumpedAt = t
        jumpTo(target + (m.lag + 0.7) * num0(s.rate))
    end if
end sub
