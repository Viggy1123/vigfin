sub init()
    m.code = m.top.findNode("code")
    m.err = m.top.findNode("err")
    m.poll = m.top.findNode("poll")
    m.code.font = "font:LargeBoldSystemFont"
    m.code.font.size = 120
    m.buttons = m.top.findNode("buttons")
    m.buttons.buttons = ["New code", "Use a password", "Change server"]
    m.buttons.observeField("selected", "onButton")
    m.poll.observeField("fire", "onPoll")
    m.top.observeField("active", "onActive")
    m.secret = ""
end sub

sub onActive()
    m.buttons.setFocus(true)
    newCode()
end sub

sub newCode()
    m.poll.control = "stop"
    m.code.text = ""
    m.err.text = ""
    m.secret = ""
    api("POST", "/QuickConnect/Initiate", "onCode", {})
end sub

sub onCode(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Code")
        m.code.text = r.json.Code
        m.secret = r.json.Secret
        m.poll.control = "start"
    else if r.status > 0
        m.err.text = "Quick Connect is turned off on this server. Use a password instead."
    else
        m.err.text = "Can't reach " + m.global.server
    end if
end sub

sub onPoll()
    if m.secret <> "" then api("GET", "/QuickConnect/Connect?secret=" + esc(m.secret), "onState")
end sub

sub onState(event as object)
    r = event.getData()
    if r.ok and r.json <> invalid and r.json.Authenticated = true
        m.poll.control = "stop"
        secret = m.secret
        m.secret = ""
        if secret <> "" then api("POST", "/Users/AuthenticateWithQuickConnect", "onSignedIn", { "Secret": secret })
    else if r.status = 404 and m.secret <> ""
        newCode() ' the server forgets a code after a while
    end if
end sub

sub onSignedIn(event as object)
    r = event.getData()
    if r.ok and has(r.json, "AccessToken")
        m.poll.control = "stop"
        m.signedIn = { token: r.json.AccessToken, userId: r.json.User.Id, userName: r.json.User.Name, seerr: "" }
        if str0(m.password) = ""
            m.global.session = m.signedIn
        else
            ' the same password signs in to requests
            api("POST", "seerr/api/v1/auth/jellyfin", "onSeerr", { username: m.user, password: m.password })
            m.password = ""
        end if
    else if r.status = 401
        m.err.text = "Wrong username or password."
    else
        m.err.text = "Could not sign in."
    end if
end sub

sub onSeerr(event as object)
    r = event.getData()
    if r.ok then m.signedIn.seerr = r.cookie
    m.global.session = m.signedIn
end sub

sub onButton()
    i = m.buttons.selected
    if i = 0 then newCode()
    if i = 1 then ask("user", "Username", "")
    if i = 2 then ask("server", "Vigfin server address", m.global.server)
end sub

sub ask(what as string, title as string, text as string)
    d = CreateObject("roSGNode", "StandardKeyboardDialog")
    d.title = title
    d.text = text
    if what = "password" then d.textEditBox.secureMode = true
    d.buttons = ["OK", "Cancel"]
    d.observeField("buttonSelected", "onAnswer")
    d.addFields({ what: what })
    m.dialog = d
    m.top.getScene().dialog = d
end sub

sub onAnswer()
    d = m.dialog
    ok = d.buttonSelected = 0
    text = d.text
    what = d.what
    d.close = true
    if not ok or (text = "" and what <> "password") then return
    if what = "user"
        m.user = text.Trim()
        ask("password", "Password for " + m.user, "")
    else if what = "password"
        m.err.text = ""
        m.password = text
        api("POST", "/Users/AuthenticateByName", "onSignedIn", { "Username": m.user, "Pw": text })
    else if what = "server"
        s = text.Trim()
        while Right(s, 1) = "/"
            s = Left(s, Len(s) - 1)
        end while
        if LCase(Left(s, 4)) <> "http" then s = "http://" + s
        m.global.session = { server: s, token: "", userId: "" }
    end if
end sub
