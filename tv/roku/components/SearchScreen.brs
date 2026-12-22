sub init()
    for each id in ["kb", "note", "grid", "wait"]
        m[id] = m.top.findNode(id)
    end for
    m.kb.observeField("text", "onText")
    m.wait.observeField("fire", "search")
    m.grid.observeField("itemSelected", "onPick")
    m.top.observeField("active", "onActive")
    m.started = false
end sub

sub onActive()
    if m.started and m.grid.content <> invalid then m.grid.setFocus(true) else m.kb.setFocus(true)
    m.started = true
end sub

sub onText()
    m.wait.control = "stop"
    m.wait.control = "start"
end sub

sub search()
    q = m.kb.text.Trim()
    if Len(q) < 2 then return
    api("GET", "/Items?recursive=true&limit=40&includeItemTypes=Movie,Series&fields=ProductionYear&searchTerm=" + esc(q) + "&userId=" + m.global.userId, "onFound", invalid, { q: q })
end sub

sub onFound(event as object)
    r = event.getData()
    q = event.getRoSGNode().context.q
    if q <> m.kb.text.Trim() then return
    items = []
    if r.ok and has(r.json, "Items") then items = r.json.Items
    m.note.visible = items.count() = 0
    m.note.text = "Nothing found for " + q
    if items.count() = 0
        m.grid.content = invalid
    else
        m.grid.content = toRow("", items, "poster")
    end if
end sub

sub onPick()
    c = m.grid.content.getChild(m.grid.itemSelected)
    if c <> invalid then openScreen("DetailScreen", { id: c.itemId })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "right" and m.kb.isInFocusChain() and m.grid.content <> invalid
        m.grid.setFocus(true)
        return true
    else if key = "left" and m.grid.hasFocus()
        m.kb.setFocus(true)
        return true
    end if
    return false
end function
