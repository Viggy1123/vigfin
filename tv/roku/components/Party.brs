sub init()
    m.away = m.top.findNode("away")
    m.away.observeField("fire", "nowAway")
    m.watching = false
    m.task = invalid
    m.leaving = invalid
    reset()
end sub

sub reset()
    m.top.setFields({ status: "off", me: "", info: { code: "", host: "" }, state: { item: "", phase: "paused", epoch: 0, waitingFor: [] }, members: [], queue: [] })
end sub

sub onAsk()
    a = m.top.ask
    if a.act = "create"
        enter({ create: { "item": a.item, "pos": a.seconds } })
    else if a.act = "join"
        enter({ code: a.code })
    else if a.act = "leave"
        goodbye()
        reset()
    else if a.act = "watching"
        watch(a.on)
    else if a.act = "send"
        say(a.msg)
    else if a.act = "control"
        control(a.msg)
    end if
end sub

sub enter(where as object)
    goodbye()
    reset()
    m.away.control = "stop"
    m.watching = true
    hello = { t: "hello", v: 1, token: m.global.token, device: "tv", watching: true }
    hello.append(where)
    m.task = CreateObject("roSGNode", "PartyTask")
    m.task.request = { server: m.global.server, hello: hello }
    m.task.observeField("got", "onGot")
    m.task.observeField("lost", "onLost")
    m.task.observeField("failed", "onFailed")
    m.task.observeField("offset", "onOffset")
    m.top.status = "connecting"
    m.task.control = "RUN"
end sub

' The connection closes by itself once this is sent. Until then something has to hold on to it.
sub goodbye()
    if m.task = invalid then return
    if m.leaving <> invalid and m.leaving.state = "run" then m.leaving.control = "STOP"
    say({ t: "leave" })
    hush()
    m.leaving = m.task
    m.task = invalid
end sub

sub hush()
    for each f in ["got", "lost", "failed", "offset"]
        m.task.unobserveField(f)
    end for
end sub

sub say(msg as object)
    if m.task <> invalid then m.task.out = msg
end sub

sub finish(why as string)
    if m.task <> invalid then hush()
    m.task = invalid
    reset()
    m.top.over = why
end sub

sub onOffset()
    m.top.offset = m.task.offset
end sub

sub onFailed()
    finish("Watch parties can't be reached right now. Try again in a moment.")
end sub

sub onLost()
    if m.task.lost and m.top.status = "on" then m.top.status = "lost"
end sub

sub onGot(event as object)
    for each x in event.getData().messages
        if x.t = "welcome"
            m.top.setFields({ me: x.me, info: x.info, members: x.members, state: x.state })
            if x.queue <> invalid then m.top.queue = x.queue
            m.top.status = "on"
            ' the seat is taken back as it was when this Roku first joined
            if not m.watching then say({ t: "watching", "on": false })
        else if x.t = "state"
            m.top.state = x.state
        else if x.t = "members"
            m.top.info = x.info
            m.top.members = x.members
        else if x.t = "queue"
            m.top.queue = x.queue
        else if x.t = "log" or x.t = "react"
            m.top.event = x
        else if x.t = "error" and x.code <> "busy"
            finish(because(x.code))
            return
        end if
    end for
end sub

function because(code as string) as string
    why = {
        auth: "Your sign-in has expired. Sign in again to join."
        gone: "That watch party is over, or the code is wrong."
        full: "That watch party is full."
        kicked: "You were removed from the watch party."
        ended: "The watch party has ended."
        replaced: "The watch party was opened somewhere else."
        limit: "Too many tries. Wait a minute and try again."
        version: "Vigfin was updated. Install the new Roku app to join."
    }[code]
    if why = invalid then return "The watch party stopped."
    return why
end function

' Whether this TV shows the video. Off is said a moment later, because the next episode closes and reopens the player.
sub watch(on as boolean)
    m.away.control = "stop"
    if on = m.watching then return
    if on
        m.watching = true
        say({ t: "watching", "on": true })
    else
        m.away.control = "start"
    end if
end sub

sub nowAway()
    m.watching = false
    say({ t: "watching", "on": false })
end sub

' Ask for a change and show it right away. The server's answer replaces the guess; so does a refusal.
sub control(c as object)
    s = m.top.state
    s.epoch = -1 ' "ready" can't be meant for a state the server hasn't confirmed
    if c.t = "play"
        s.phase = "waiting"
    else if c.t = "pause" or c.t = "ended"
        s.phase = "paused"
        s["pos"] = c["pos"]
    else if c.t = "seek"
        if s.phase <> "paused" then s.phase = "waiting"
        s["pos"] = c["pos"]
    else
        say(c)
        return
    end if
    m.top.state = s
    say(c)
end sub
