' Movies, TV Shows or the watchlist as a poster grid, loaded a page at a time.
sub init()
    for each id in ["title", "sorts", "grid", "note", "count"]
        m[id] = m.top.findNode(id)
    end for
    m.page = 84
    m.order = ["SortName&sortOrder=Ascending", "DateCreated,SortName&sortOrder=Descending", "PremiereDate,SortName&sortOrder=Descending", "CommunityRating,SortName&sortOrder=Descending"]
    m.unwatched = false
    showSorts()
    m.sorts.observeField("selected", "onSort")
    m.grid.observeField("itemFocused", "onItem")
    m.grid.observeField("itemSelected", "onPick")
    m.top.observeField("active", "onActive")
    m.version = 0
    m.started = false
end sub

' the four sort orders, then a switch that works together with any of them
sub showSorts()
    last = "Unwatched only"
    if m.unwatched then last = "✓ Unwatched only"
    m.sorts.buttons = ["Name", "Date added", "Release date", "Rating", last]
end sub

sub onActive()
    if m.started
        m.grid.setFocus(true)
        return
    end if
    m.started = true
    m.title.text = m.top.params.title
    m.sorts.current = 0
    if m.top.params.watchlist = true then m.sorts.current = 1
    m.sorts.setFocus(true)
    reload()
end sub

sub reload()
    m.version = m.version + 1
    m.total = -1
    m.loading = false
    m.grid.content = CreateObject("roSGNode", "ContentNode")
    m.note.text = "Loading"
    m.note.visible = true
    more()
end sub

sub more()
    n = m.grid.content.getChildCount()
    if m.loading or (m.total >= 0 and n >= m.total) then return
    m.loading = true
    p = m.top.params
    q = "/Items?recursive=true&imageTypeLimit=1&fields=ProductionYear&userId=" + m.global.userId + "&startIndex=" + n.ToStr() + "&limit=" + m.page.ToStr() + "&sortBy=" + m.order[m.sorts.current]
    filters = []
    if p.watchlist = true then filters.push("Likes")
    if p.favorites = true then filters.push("IsFavorite")
    if m.unwatched then filters.push("IsUnplayed")
    if filters.count() > 0 then q = q + "&filters=" + filters.Join(",")
    if p.watchlist = true or p.favorites = true
        q = q + "&includeItemTypes=Movie,Series"
    else
        q = q + "&parentId=" + p.parentId + "&includeItemTypes=" + p.itemType
    end if
    api("GET", q, "onPage", invalid, { version: m.version })
end sub

sub onPage(event as object)
    if event.getRoSGNode().context.version <> m.version then return ' the sort changed meanwhile
    m.loading = false
    r = event.getData()
    if not r.ok or not has(r.json, "Items")
        m.note.text = "Could not load this list."
        return
    end if
    first = m.grid.content.getChildCount() = 0
    m.total = r.json.TotalRecordCount
    if r.json.Items.count() = 0 then m.total = m.grid.content.getChildCount()
    nodes = []
    for each it in r.json.Items
        nodes.push(toNode(it, "poster"))
    end for
    m.grid.content.appendChildren(nodes)
    m.note.visible = m.total = 0
    m.note.text = "Nothing here yet."
    if m.top.params.favorites = true then m.note.text = "No favorites yet. Add one from its page."
    if m.top.params.watchlist = true then m.note.text = "Your watchlist is empty. Add a movie or show from its page."
    if m.unwatched then m.note.text = "You're all caught up."
    m.count.text = ""
    if m.total = 1 then m.count.text = "1 title"
    if m.total > 1 then m.count.text = m.total.ToStr() + " titles"
    if first and m.total > 0 then m.grid.setFocus(true)
end sub

sub onItem()
    if m.grid.itemFocused > m.grid.content.getChildCount() - 28 then more()
end sub

sub onPick()
    c = m.grid.content.getChild(m.grid.itemSelected)
    if c <> invalid then openScreen("DetailScreen", { id: c.itemId })
end sub

sub onSort()
    if m.sorts.selected = m.order.count()
        m.unwatched = not m.unwatched
        showSorts()
        reload()
        return
    end if
    if m.sorts.selected = m.sorts.current then return
    m.sorts.current = m.sorts.selected
    reload()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "up" and m.grid.hasFocus()
        m.sorts.index = m.sorts.current
        m.sorts.setFocus(true)
        return true
    else if key = "down" and m.sorts.hasFocus() and m.grid.content.getChildCount() > 0
        m.grid.setFocus(true)
        return true
    end if
    return false
end function
