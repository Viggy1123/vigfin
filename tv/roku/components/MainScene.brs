' Holds the open screens (last one on top) and the sign-in that all of them share.

sub init()
    m.stack = m.top.findNode("stack")
    ' pictures from an https address need this, and every screen inherits it
    agent = CreateObject("roHttpAgent")
    agent.SetCertificatesFile("common:/certs/ca-bundle.crt")
    agent.InitClientCertificates()
    m.top.setHttpAgent(agent)
    reg = CreateObject("roRegistrySection", "vigfin")
    id = reg.Read("deviceId")
    if id = ""
        id = CreateObject("roDeviceInfo").GetRandomUUID()
        reg.Write("deviceId", id)
        reg.Flush()
    end if
    server = reg.Read("server")
    if server = "" then server = "http://192.168.86.27:8097"
    m.global.addFields({ server: server, token: reg.Read("token"), userId: reg.Read("userId"), userName: reg.Read("userName"), seerr: reg.Read("seerr"), deviceId: id })
    m.global.addField("party", "node", false)
    m.global.party = CreateObject("roSGNode", "Party")
    m.global.addField("session", "assocarray", true)
    m.global.observeField("session", "onSession")
    start()
end sub

sub start()
    while m.stack.getChildCount() > 0
        m.stack.removeChildIndex(0)
    end while
    if m.global.token = "" then push("LoginScreen", {}) else push("HomeScreen", {})
end sub

' Any screen can sign in, sign out or change the server by setting m.global.session
sub onSession()
    s = m.global.session
    if s.token = "" then s.seerr = "" ' signed out of one, signed out of both
    m.global.party.ask = { act: "leave" }
    reg = CreateObject("roRegistrySection", "vigfin")
    for each key in ["server", "token", "userId", "userName", "seerr"]
        if s[key] <> invalid
            m.global.setField(key, s[key])
            reg.Write(key, s[key])
        end if
    end for
    reg.Flush()
    start()
end sub

sub push(name as string, params as object)
    n = m.stack.getChildCount()
    if n > 0 then m.stack.getChild(n - 1).visible = false
    s = CreateObject("roSGNode", name)
    s.observeField("open", "onOpen")
    s.observeField("done", "onDone")
    m.stack.appendChild(s)
    s.params = params
    s.active = true
end sub

sub onOpen(event as object)
    o = event.getData()
    if o.replace = true then m.stack.removeChildIndex(m.stack.getChildCount() - 1)
    push(o.screen, o.params)
end sub

sub onDone()
    pop()
end sub

function pop() as boolean
    n = m.stack.getChildCount()
    if n < 2 then return false
    top = m.stack.getChild(n - 1)
    top.unobserveField("open")
    top.unobserveField("done")
    m.stack.removeChildIndex(n - 1)
    below = m.stack.getChild(n - 2)
    below.visible = true
    below.active = true
    return true
end function

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "back" then return pop()
    return false
end function
