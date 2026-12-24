sub init()
    for each id in ["bg", "title", "meta", "over", "rows", "note", "connect"]
        m[id] = m.top.findNode(id)
    end for
    m.connect.observeField("selected", "onConnect")
    m.rows.observeField("rowItemFocused", "onCard")
    m.rows.observeField("rowItemSelected", "onPick")
    m.top.observeField("active", "onActive")
    m.base = "seerr/api/v1"
end sub

sub onActive()
    m.top.setFocus(true)
    if m.rows.content <> invalid then m.rows.setFocus(true)
    ' also after a request was made: its status is new
    api("GET", m.base + "/auth/me", "onMe")
end sub

sub onMe(event as object)
    r = event.getData()
    if r.status = 401 or r.status = 403
        ask("Requests need your password once. Enter the Jellyfin password for " + m.global.userName + ".")
        return
    else if not r.ok or r.json = invalid
        m.note.text = "Can't reach Seerr right now."
        m.note.visible = m.rows.content = invalid
        return
    end if
    m.connect.visible = false
    m.want = [
        { title: "Trending", path: "/discover/trending" }
        { title: "Popular Movies", path: "/discover/movies" }
        { title: "Popular TV Shows", path: "/discover/tv" }
        { title: "Coming Soon", path: "/discover/movies/upcoming" }
        { title: "Your Requests", items: [] }
    ]
    m.left = 5
    for i = 0 to 3
        api("GET", m.base + m.want[i].path, "onRow", invalid, { i: i })
    end for
    api("GET", m.base + "/request?take=12&skip=0&sort=added&filter=all&requestedBy=" + str0(r.json.id), "onRequests")
end sub

sub onRow(event as object)
    r = event.getData()
    items = []
    if r.ok and has(r.json, "results")
        for each x in r.json.results
            if x.mediaType <> "person" then items.push(x)
        end for
    end if
    m.want[event.getRoSGNode().context.i].items = items
    oneLess()
end sub

' A request only names the title by number, so look each one up
sub onRequests(event as object)
    r = event.getData()
    seen = {}
    m.mine = []
    if r.ok and has(r.json, "results")
        for each q in r.json.results
            key = str0(q.type) + "/" + str0(q.media.tmdbId)
            if seen[key] = invalid
                seen[key] = true
                m.mine.push({ key: key, type: q.type })
            end if
        end for
    end if
    m.left = m.left + m.mine.count()
    for i = 0 to m.mine.count() - 1
        api("GET", m.base + "/" + m.mine[i].key, "onMine", invalid, { i: i })
    end for
    oneLess()
end sub

sub onMine(event as object)
    r = event.getData()
    x = m.mine[event.getRoSGNode().context.i]
    if r.ok and r.json <> invalid
        x.item = r.json
        x.item["mediaType"] = x.type
    end if
    oneLess()
end sub

sub oneLess()
    m.left = m.left - 1
    if m.left > 0 then return
    for each x in m.mine
        if x.item <> invalid then m.want[4].items.push(x.item)
    end for
    root = CreateObject("roSGNode", "ContentNode")
    for each w in m.want
        if w.items.count() > 0
            row = root.createChild("ContentNode")
            row.title = w.title
            for each it in w.items
                row.appendChild(askNode(it))
            end for
        end if
    end for
    n = root.getChildCount()
    m.note.visible = n = 0
    m.note.text = "Nothing to show right now."
    if n = 0 then return
    was = invalid
    if m.rows.content <> invalid then was = m.rows.rowItemFocused
    m.rows.content = root
    if was <> invalid and was.count() = 2 and was[0] < n then m.rows.jumpToRowItem = was
    m.rows.setFocus(true)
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
    if c <> invalid then openCard(c)
end sub

' ---------- signing in to Seerr ----------
sub ask(text as string)
    m.note.text = text
    m.note.visible = true
    m.connect.buttons = ["Enter password"]
    m.connect.visible = true
    m.connect.setFocus(true)
end sub

sub onConnect()
    d = CreateObject("roSGNode", "StandardKeyboardDialog")
    d.title = "Password for " + m.global.userName
    d.textEditBox.secureMode = true
    d.buttons = ["OK", "Cancel"]
    d.observeField("buttonSelected", "onPassword")
    m.dialog = d
    m.top.getScene().dialog = d
end sub

sub onPassword()
    d = m.dialog
    text = d.text
    ok = d.buttonSelected = 0
    d.close = true
    if ok then api("POST", m.base + "/auth/jellyfin", "onSignedIn", { username: m.global.userName, password: text })
end sub

sub onSignedIn(event as object)
    r = event.getData()
    if not r.ok
        ask("That password did not work.")
        return
    end if
    m.global.seerr = r.cookie
    reg = CreateObject("roRegistrySection", "vigfin")
    reg.Write("seerr", r.cookie)
    reg.Flush()
    m.note.text = "Loading"
    m.connect.visible = false
    onActive()
end sub
