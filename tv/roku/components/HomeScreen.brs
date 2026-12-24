sub init()
    for each id in ["bg", "menu", "title", "meta", "over", "rows", "note", "clock", "tick"]
        m[id] = m.top.findNode(id)
    end for
    m.menu.observeField("selected", "onMenu")
    m.rows.observeField("rowItemFocused", "onCard")
    m.rows.observeField("rowItemSelected", "onPick")
    m.top.observeField("active", "onActive")
    m.tick.observeField("fire", "showTime")
    m.tick.control = "start"
    showTime()
    m.links = [{ label: "Home" }]
    m.menu.buttons = ["Home"]
    m.menu.current = 0
    m.libs = []
    m.because = []
    m.left = 1
    m.where = [0, 0]
    m.menu.setFocus(true)
end sub

sub showTime()
    now = CreateObject("roDateTime")
    now.ToLocalTime()
    m.clock.text = timeText(now)
end sub

' Runs every time Home comes back on top, so Continue Watching is always current
sub onActive()
    if m.rows.content <> invalid and m.rows.isInFocusChain() then m.where = m.rows.rowItemFocused
    if m.menu.hasFocus() = false then m.rows.setFocus(true)
    api("GET", "/UserViews?userId=" + m.global.userId, "onViews")
end sub

sub onViews(event as object)
    r = event.getData()
    if r.status = 401
        m.global.session = { token: "", userId: "" }
        return
    end if
    if not r.ok or not has(r.json, "Items")
        m.note.text = "Can't reach the server. Press OK to try again."
        m.note.visible = m.rows.content = invalid
        m.links = [{ label: "Try again", retry: true }, { label: "Settings", screen: "settings" }]
        m.menu.buttons = ["Try again", "Settings"]
        m.menu.setFocus(true)
        return
    end if
    m.links = [{ label: "Home" }]
    m.libs = []
    for each v in r.json.Items
        kind = str0(v.CollectionType)
        if kind = "movies" or kind = "tvshows"
            m.libs.push(v)
            t = "Movie"
            if kind = "tvshows" then t = "Series"
            m.links.push({ label: v.Name, screen: "GridScreen", params: { title: v.Name, parentId: v.Id, itemType: t } })
        end if
    end for
    m.links.push({ label: "Live TV", screen: "GuideScreen", params: {} })
    m.links.push({ label: "Discover", screen: "DiscoverScreen", params: {} })
    m.links.push({ label: "Watchlist", screen: "GridScreen", params: { title: "Watchlist", mine: true } })
    m.links.push({ label: "Watch Party", screen: "PartyScreen", params: {} })
    m.links.push({ label: "Search", screen: "SearchScreen", params: {} })
    m.links.push({ label: "Settings", screen: "settings" })
    names = []
    for each l in m.links
        names.push(l.label)
    end for
    m.menu.buttons = names

    ' ask for every row at once, then show them together in this order
    f = "&fields=Overview,Genres,ProductionYear&imageTypeLimit=1&userId=" + m.global.userId
    m.want = [
        { title: "Continue Watching", kind: "wide", path: "/UserItems/Resume?limit=24&mediaTypes=Video" + f }
        { title: "Next Up", kind: "wide", path: "/Shows/NextUp?limit=24&enableResumable=false" + f }
    ]
    for each v in m.libs
        m.want.push({ title: "Recently Added " + v.Name, kind: "poster", path: "/Items/Latest?limit=24&groupItems=true&parentId=" + v.Id + f })
    end for
    m.want.push({ title: "Watchlist", kind: "poster", path: "/Items?filters=Likes&recursive=true&includeItemTypes=Movie,Series&sortBy=DateCreated&sortOrder=Descending&limit=24" + f })
    m.left = m.want.count()
    for i = 0 to m.want.count() - 1
        api("GET", m.want[i].path, "onRow", invalid, { i: i })
    end for
    api("GET", "smart/because", "onBecause")
end sub

' "Because you watched" takes the server a moment, so these rows are added below the others when they come
sub onBecause(event as object)
    r = event.getData()
    if not r.ok or type(r.json) <> "roArray" then return
    if FormatJson(r.json) = FormatJson(m.because) then return
    first = m.because.count() = 0
    m.because = r.json
    if m.left > 0 then return ' the other rows are still on their way, and will bring these along
    if not first or m.rows.content = invalid or m.rows.content.getChildCount() = 0
        if m.rows.isInFocusChain() then m.where = m.rows.rowItemFocused
        showRows()
        return
    end if
    sizes = m.rows.rowItemSize
    heights = m.rows.rowHeights
    for each b in m.because
        sizes.push([340, 268])
        heights.push(330)
    end for
    m.rows.rowItemSize = sizes
    m.rows.rowHeights = heights
    for each b in m.because
        m.rows.content.appendChild(toRow(b.title, b.items, "wide"))
    end for
end sub

sub onRow(event as object)
    r = event.getData()
    w = m.want[event.getRoSGNode().context.i]
    items = []
    if r.ok and r.json <> invalid
        if type(r.json) = "roArray"
            items = r.json
        else if has(r.json, "Items")
            items = r.json.Items
        end if
    end if
    w.items = items
    m.left = m.left - 1
    if m.left = 0 then showRows()
end sub

sub showRows()
    root = CreateObject("roSGNode", "ContentNode")
    sizes = []
    heights = []
    for each w in m.want
        if w.items <> invalid and w.items.count() > 0
            root.appendChild(toRow(w.title, w.items, w.kind))
            if w.kind = "wide"
                sizes.push([340, 268])
                heights.push(330)
            else
                sizes.push([214, 397])
                heights.push(460)
            end if
        end if
    end for
    for each b in m.because
        root.appendChild(toRow(b.title, b.items, "wide"))
        sizes.push([340, 268])
        heights.push(330)
    end for
    first = m.rows.content = invalid
    m.rows.rowItemSize = sizes
    m.rows.rowHeights = heights
    m.rows.content = root
    n = root.getChildCount()
    m.note.visible = n = 0
    if n = 0
        m.note.text = "Nothing here yet."
        m.menu.setFocus(true)
        return
    end if
    if first
        m.rows.setFocus(true)
    else
        r = m.where[0]
        if r >= n then r = n - 1
        c = m.where[1]
        if c >= root.getChild(r).getChildCount() then c = 0
        m.rows.jumpToRowItem = [r, c]
    end if
    onCard()
end sub

function focusedCard() as object
    at = m.rows.rowItemFocused
    if m.rows.content = invalid or at = invalid or at.count() < 2 then return invalid
    row = m.rows.content.getChild(at[0])
    if row = invalid then return invalid
    return row.getChild(at[1])
end function

sub onCard()
    c = focusedCard()
    if c = invalid then return
    m.title.text = c.title
    m.meta.text = c.meta
    m.over.text = c.description
    m.bg.uri = c.backdrop
end sub

sub onPick()
    c = focusedCard()
    if c = invalid then return
    m.where = m.rows.rowItemFocused ' where Back returns to
    openCard(c)
end sub

sub onMenu()
    l = m.links[m.menu.selected]
    if l = invalid then return
    if l.retry = true
        onActive()
    else if l.screen = invalid
        if m.rows.content <> invalid then m.rows.setFocus(true)
    else if l.screen = "settings"
        settings()
    else
        openScreen(l.screen, l.params)
    end if
end sub

sub settings()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = "Settings"
    d.message = ["Signed in as " + m.global.userName, m.global.server]
    d.buttons = ["Close", "Sign out", "Change server"]
    d.observeField("buttonSelected", "onSettings")
    m.dialog = d
    m.top.getScene().dialog = d
end sub

sub onSettings()
    i = m.dialog.buttonSelected
    m.dialog.close = true
    if i = 0 then return
    if i = 1 then api("POST", "/Sessions/Logout", "", {})
    ' both end at the sign-in screen, which has the server address too
    m.global.session = { token: "", userId: "", userName: "" }
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "up" and m.rows.isInFocusChain()
        m.where = m.rows.rowItemFocused
        m.menu.index = 0
        m.menu.setFocus(true)
        return true
    else if key = "down" and m.menu.hasFocus() and m.rows.content <> invalid and m.rows.content.getChildCount() > 0
        m.rows.setFocus(true)
        return true
    else if key = "back" and m.rows.isInFocusChain()
        m.menu.index = 0
        m.menu.setFocus(true)
        return true
    end if
    return false
end function
