sub init()
    for each id in ["a", "b", "fade", "fadeA", "fadeB", "rest"]
        m[id] = m.top.findNode(id)
    end for
    m.shown = m.a
    m.coming = invalid
    m.a.observeField("loadStatus", "onLoad")
    m.b.observeField("loadStatus", "onLoad")
    m.rest.observeField("fire", "change")
end sub

' wait for focus to rest, so running along a row doesn't load a picture per card
sub onUri()
    m.rest.control = "stop"
    m.rest.control = "start"
end sub

sub change()
    uri = m.top.uri
    if uri = m.shown.uri and m.shown.opacity > 0
        m.coming = invalid
        return
    end if
    m.fade.control = "stop"
    m.coming = m.a
    if m.shown.isSameNode(m.a) then m.coming = m.b
    m.shown.opacity = 1
    m.coming.opacity = 0
    if uri = ""
        swap(0)
    else if m.coming.uri = uri and m.coming.loadStatus = "ready"
        swap(1)
    else
        m.coming.uri = uri
    end if
end sub

sub onLoad(event as object)
    if m.coming = invalid or not m.coming.isSameNode(event.getRoSGNode()) then return
    if event.getData() = "ready" then swap(1)
    if event.getData() = "failed" then swap(0)
end sub

sub swap(target as float)
    old = m.shown
    m.shown = m.coming
    m.coming = invalid
    if m.shown.isSameNode(m.a)
        m.fadeA.keyValue = [0, target]
        m.fadeB.keyValue = [old.opacity, 0]
    else
        m.fadeB.keyValue = [0, target]
        m.fadeA.keyValue = [old.opacity, 0]
    end if
    m.fade.control = "start"
end sub
