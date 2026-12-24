' A poster grid, loaded a page at a time: a library, your own lists, a collection, or everything with a person in it.
sub init()
    for each id in ["title", "bar", "grid", "note", "count", "menu"]
        m[id] = m.top.findNode(id)
    end for
    m.page = 84
    m.sorts = [
        { label: "Name", by: "SortName&sortOrder=Ascending" }
        { label: "Date added", by: "DateCreated,SortName&sortOrder=Descending" }
        { label: "Release date", by: "PremiereDate,SortName&sortOrder=Descending" }
        { label: "Rating", by: "CommunityRating,SortName&sortOrder=Descending" }
    ]
    m.lists = ["Watchlist", "Favorites", "Collections"]
    m.list = 0
    m.sort = 0
    m.genre = ""
    m.letter = ""
    m.genres = []
    m.unwatched = false
    m.bar.observeField("selected", "onBar")
    m.grid.observeField("itemFocused", "onItem")
    m.grid.observeField("itemSelected", "onPick")
    m.menu.observeField("selected", "onChoice")
    m.menu.observeField("closed", "closeMenu")
    m.top.observeField("active", "onActive")
    m.version = 0
    m.started = false
end sub

sub onActive()
    if m.started
        m.grid.setFocus(true)
        return
    end if
    m.started = true
    p = m.top.params
    m.library = p.parentId <> invalid
    if p.mine = true then m.sort = 1
    if p.collection <> invalid or p.person <> invalid then m.sort = 2
    m.title.text = p.title
    showBar()
    m.bar.setFocus(true)
    reload()
    if m.library then api("GET", "/Items/Filters?parentId=" + p.parentId + "&includeItemTypes=" + p.itemType + "&userId=" + m.global.userId, "onGenres")
end sub

sub onGenres(event as object)
    r = event.getData()
    if not r.ok or not has(r.json, "Genres") then return
    m.genres = r.json.Genres
    m.genres.Sort("i")
    showBar()
end sub

sub showBar()
    list = []
    m.does = []
    if m.top.params.mine = true
        for i = 0 to m.lists.count() - 1
            add(list, m.lists[i], "list" + i.ToStr())
        end for
        m.title.text = m.lists[m.list]
    end if
    if m.library
        if m.genres.count() > 1
            if m.genre = "" then add(list, "Genre", "genre") else add(list, "✓ " + m.genre, "genre")
        end if
        if m.letter = ""
            add(list, "A to Z", "letter")
        else if m.letter = "#"
            add(list, "✓ Starts with a number", "letter")
        else
            add(list, "✓ Starts with " + m.letter, "letter")
        end if
    end if
    add(list, "Sort: " + m.sorts[m.sort].label, "sort")
    if not collections()
        if m.unwatched then add(list, "✓ Unwatched only", "unwatched") else add(list, "Unwatched only", "unwatched")
    end if
    m.bar.buttons = list
    if m.top.params.mine = true then m.bar.current = m.list
end sub

sub add(list as object, label as string, what as string)
    list.push(label)
    m.does.push(what)
end sub

function collections() as boolean
    return m.top.params.mine = true and m.list = 2
end function

sub reload()
    m.version = m.version + 1
    m.total = -1
    m.loading = false
    m.grid.content = CreateObject("roSGNode", "ContentNode")
    m.count.text = ""
    m.note.text = "Loading"
    m.note.visible = true
    more()
end sub

sub more()
    n = m.grid.content.getChildCount()
    if m.loading or (m.total >= 0 and n >= m.total) then return
    m.loading = true
    p = m.top.params
    q = "/Items?imageTypeLimit=1&fields=ProductionYear&userId=" + m.global.userId + "&startIndex=" + n.ToStr() + "&limit=" + m.page.ToStr() + "&sortBy=" + m.sorts[m.sort].by
    filters = []
    if m.unwatched and not collections() then filters.push("IsUnplayed")
    if p.mine = true
        types = "Movie,Series"
        if m.list = 0 then filters.push("Likes")
        if m.list = 1 then filters.push("IsFavorite")
        if m.list = 2 then types = "BoxSet"
        q = q + "&recursive=true&includeItemTypes=" + types
    else if p.collection <> invalid
        q = q + "&parentId=" + p.collection
    else if p.person <> invalid
        q = q + "&recursive=true&includeItemTypes=Movie,Series&personIds=" + p.person
    else
        q = q + "&recursive=true&parentId=" + p.parentId + "&includeItemTypes=" + p.itemType
        if m.genre <> "" then q = q + "&genres=" + esc(m.genre)
        if m.letter = "#" then q = q + "&nameLessThan=A"
        if m.letter <> "" and m.letter <> "#" then q = q + "&nameStartsWith=" + m.letter
    end if
    if filters.count() > 0 then q = q + "&filters=" + filters.Join(",")
    api("GET", q, "onPage", invalid, { version: m.version })
end sub

sub onPage(event as object)
    if event.getRoSGNode().context.version <> m.version then return ' the list changed meanwhile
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
    m.note.text = emptyText()
    if m.total = 1 then m.count.text = "1 title"
    if m.total > 1 then m.count.text = m.total.ToStr() + " titles"
    if first and m.total > 0 and not m.menu.visible then m.grid.setFocus(true)
end sub

function emptyText() as string
    if m.genre <> "" or m.letter <> "" then return "Nothing matches these filters."
    if m.unwatched and not collections() then return "You're all caught up."
    if m.top.params.mine <> true then return "Nothing here yet."
    return ["Your watchlist is empty. Add a movie or show from its page.", "No favorites yet. Add one from its page.", "No collections yet."][m.list]
end function

sub onItem()
    if m.grid.itemFocused > m.grid.content.getChildCount() - 28 then more()
end sub

sub onPick()
    c = m.grid.content.getChild(m.grid.itemSelected)
    if c <> invalid then openCard(c)
end sub

sub onBar()
    what = m.does[m.bar.selected]
    if what = "unwatched"
        m.unwatched = not m.unwatched
        showBar()
        reload()
    else if Left(what, 4) = "list"
        m.list = Val(Mid(what, 5))
        showBar()
        reload()
    else
        openMenu(what)
    end if
end sub

sub openMenu(kind as string)
    list = []
    m.choices = []
    if kind = "sort"
        m.menu.title = "Sort by"
        for i = 0 to m.sorts.count() - 1
            choice(list, m.sorts[i].label, i, i = m.sort)
        end for
    else if kind = "genre"
        m.menu.title = "Genre"
        choice(list, "All genres", "", m.genre = "")
        for each g in m.genres
            choice(list, g, g, g = m.genre)
        end for
    else
        m.menu.title = "Starts with"
        choice(list, "Anything", "", m.letter = "")
        choice(list, "A number", "#", m.letter = "#")
        for i = 65 to 90
            choice(list, Chr(i), Chr(i), m.letter = Chr(i))
        end for
    end if
    m.kind = kind
    m.menu.options = list
    m.menu.visible = true
    m.menu.setFocus(true)
end sub

sub choice(list as object, label as string, value as dynamic, on as boolean)
    list.push({ label: label, on: on })
    m.choices.push(value)
end sub

sub closeMenu()
    m.menu.visible = false
    m.bar.setFocus(true)
end sub

sub onChoice()
    v = m.choices[m.menu.selected]
    closeMenu()
    if m.kind = "sort"
        m.sort = v
    else if m.kind = "genre"
        m.genre = v
    else
        m.letter = v
    end if
    showBar()
    reload()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "up" and m.grid.hasFocus()
        m.bar.setFocus(true)
        return true
    else if key = "down" and m.bar.hasFocus() and m.grid.content.getChildCount() > 0
        m.grid.setFocus(true)
        return true
    end if
    return false
end function
