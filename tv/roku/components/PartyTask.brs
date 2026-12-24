sub init()
    m.top.functionName = "talk"
end sub

function wallMs() as double
    d = CreateObject("roDateTime")
    return d.AsSeconds() * 1000# + d.GetMilliseconds()
end function

function transfer(path as string) as object
    x = CreateObject("roUrlTransfer")
    x.SetCertificatesFile("common:/certs/ca-bundle.crt")
    x.InitClientCertificates()
    x.RetainBodyOnError(true)
    x.AddHeader("Content-Type", "application/json")
    x.SetUrl(m.top.request.server + "/watch-party/" + path)
    x.SetMessagePort(m.port)
    return x
end function

sub talk()
    m.port = CreateObject("roMessagePort")
    m.top.observeField("out", m.port)
    m.hello = m.top.request.hello
    m.alive = CreateObject("roTimespan") ' only ever goes forward, unlike the date
    m.samples = []
    m.rtt = 100
    tries = 0
    welcomed = false
    while true
        why = connected()
        if why = "over" then return
        if m.welcomed
            welcomed = true
            tries = 0
        end if
        if not welcomed and tries >= 2
            m.top.failed = true
            return
        end if
        if welcomed then m.top.lost = true
        rest = [400, 800, 1600, 3200, 6000, 8000]
        n = tries
        if n > 5 then n = 5
        tries = tries + 1
        sleep(rest[n] + Rnd(400))
    end while
end sub

' One connection, until it breaks ("again") or the party is finished with this device ("over")
function connected() as string
    m.welcomed = false
    m.poll = transfer("line")
    m.push = transfer("line")
    m.clock = transfer("health")
    m.line = ""
    m.waiting = []
    m.pushing = false
    m.closed = false
    asked = m.alive.TotalMilliseconds()
    pinged = -100000
    clocks = 0
    m.clockSent = -1
    if not m.poll.AsyncPostFromString(FormatJson({ wait: true, messages: [m.hello] })) then return "again"
    while true
        msg = wait(200, m.port)
        t = m.alive.TotalMilliseconds()
        if type(msg) = "roUrlEvent"
            code = msg.GetResponseCode()
            id = msg.GetSourceIdentity()
            if id = m.poll.GetIdentity()
                json = invalid
                if code = 200 then json = ParseJson(msg.GetString())
                if json = invalid or json.messages = invalid then return quit("again")
                m.line = json.line
                over = take(json.messages)
                if over <> "" then return quit(over)
                if json.closed = true then return quit("again")
                m.poll = transfer("line")
                asked = t
                if not m.poll.AsyncPostFromString(FormatJson({ line: m.line, wait: true })) then return quit("again")
            else if id = m.push.GetIdentity()
                m.pushing = false
                if code <> 200 then return quit("again")
                if m.closed then return quit("over")
            else if id = m.clock.GetIdentity() and m.clockSent >= 0
                json = invalid
                if code = 200 then json = ParseJson(msg.GetString())
                if json <> invalid and json.now <> invalid then measured(json.now, t)
                m.clockSent = -1
            end if
        else if type(msg) = "roSGNodeEvent"
            o = msg.getData()
            ' only the newest report about the video matters
            if o.t = "status" and m.waiting.count() > 0 and m.waiting[m.waiting.count() - 1].t = "status" then m.waiting.pop()
            m.waiting.push(o)
        end if
        for each o in m.waiting
            if o.t = "leave" and m.line = "" then return quit("over")
            if o.t = "leave" and not m.pushing then m.closed = true
        end for
        if m.line <> "" and m.waiting.count() > 0 and not m.pushing
            m.push = transfer("line")
            m.pushing = m.push.AsyncPostFromString(FormatJson({ line: m.line, messages: m.waiting }))
            m.waiting = []
        end if
        ' the server answers at least every 8 seconds, even when nothing happens
        if t - asked > 14000 then return quit("again")
        ' set the clock: a few times quickly, then now and then
        every = 10000
        if clocks < 5 then every = 300
        if m.clockSent < 0 and t - pinged > every
            pinged = t
            clocks = clocks + 1
            m.clockWall = wallMs()
            m.clockSent = t
            if not m.clock.AsyncGetToString() then m.clockSent = -1
        else if m.clockSent >= 0 and t - m.clockSent > 5000
            m.clock.AsyncCancel()
            m.clock = transfer("health")
            m.clockSent = -1
        end if
    end while
end function

function quit(why as string) as string
    m.poll.AsyncCancel()
    m.clock.AsyncCancel()
    if not m.pushing then return why
    if why <> "over" then m.push.AsyncCancel() else wait(1000, m.port)
    return why
end function

' Passes messages on. Returns "over" when there is no way back in, "again" to reconnect.
function take(messages as object) as string
    why = ""
    for each x in messages
        if x.t = "welcome"
            m.welcomed = true
            m.hello.delete("create")
            m.hello.code = x.info.code
            m.hello.member = { id: x.me, key: x.key }
            m.top.lost = false
        else if x.t = "error"
            if x.code = "busy" then return "again"
            why = "over"
        end if
    end for
    if messages.count() > 0 then m.top.got = { messages: messages }
    return why
end function

' The shortest round trips say most about the difference between the two clocks
sub measured(server as dynamic, t as integer)
    trip = t - m.clockSent
    wall = wallMs()
    ' this Roku's own clock was corrected meanwhile
    if m.samples.count() > 0 and Abs((wall - t) - m.base) > 400 then m.samples = []
    m.base = wall - t
    m.samples.push({ offset: server - (m.clockWall + trip / 2), trip: trip })
    if m.samples.count() > 8 then m.samples.shift()
    best = m.samples[0]
    for each s in m.samples
        if s.trip < best.trip then best = s
    end for
    m.top.offset = best.offset
    m.rtt = m.rtt * 0.7 + trip * 0.3
    if m.line <> "" then m.waiting.push({ t: "ping", c: 0, rtt: Int(m.rtt) })
end sub
