sub init()
    for each id in ["kb", "note", "grid", "wait", "fits"]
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
    api("GET", "/Items?recursive=true&limit=40&includeItemTypes=Movie,Series,BoxSet&fields=ProductionYear&searchTerm=" + esc(q) + "&userId=" + m.global.userId, "onFound", invalid, { q: q })
    m.found = invalid
    m.fit = invalid
    m.extra = []
    api("GET", "smart/search?q=" + esc(q), "onFit", invalid, { q: q })
    if m.global.seerr <> "" then api("GET", "seerr/api/v1/search?page=1&query=" + esc(q), "onExtra", invalid, { q: q })
end sub

' The words may be a description, like "90s heist movies"
sub onFit(event as object)
    r = event.getData()
    if event.getRoSGNode().context.q <> m.kb.text.Trim() or not r.ok or not has(r.json, "active") then return
    if r.json.active <> true then return
    m.fit = r.json
    if m.found <> invalid then showResults()
end sub

' Titles from Seerr come after the library's own
sub onExtra(event as object)
    r = event.getData()
    if event.getRoSGNode().context.q <> m.kb.text.Trim() or not r.ok or not has(r.json, "results") then return
    for each x in r.json.results
        have = x.mediaInfo <> invalid and num0(x.mediaInfo.status) = 5
        if x.mediaType <> "person" and not have then m.extra.push(x)
    end for
    if m.found <> invalid then showResults()
end sub

sub onFound(event as object)
    r = event.getData()
    q = event.getRoSGNode().context.q
    if q <> m.kb.text.Trim() then return
    items = []
    if r.ok and has(r.json, "Items") then items = r.json.Items
    m.found = items
    showResults()
end sub

sub showResults()
    found = m.found
    extra = m.extra
    m.fits.text = ""
    if m.fit <> invalid
        ' Jellyfin's own search matches any one word, which for a description is mostly noise
        found = []
        found.append(m.fit.titles)
        found.append(m.fit.items)
        extra = m.fit.wanted
        m.fits.text = m.fit.labels.Join("  ·  ")
    end if
    row = toRow("", found, "poster")
    for each x in extra
        n = askNode(x)
        if n.subtitle = "" or Len(n.subtitle) = 4 then n.subtitle = (n.subtitle + "  Request").Trim()
        row.appendChild(n)
    end for
    m.note.visible = row.getChildCount() = 0
    m.note.text = "Nothing found for " + m.kb.text.Trim()
    had = m.grid.hasFocus()
    if row.getChildCount() = 0
        m.grid.content = invalid
        if had then m.kb.setFocus(true)
    else
        m.grid.content = row
    end if
end sub

sub onPick()
    c = m.grid.content.getChild(m.grid.itemSelected)
    if c <> invalid then openCard(c)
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
