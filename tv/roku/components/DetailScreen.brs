sub init()
    for each id in ["bg", "title", "meta", "over", "acts", "seasons", "rows"]
        m[id] = m.top.findNode(id)
    end for
    m.acts.observeField("selected", "onAct")
    m.seasons.observeField("selected", "onSeason")
    m.rows.observeField("rowItemSelected", "onCard")
    m.top.observeField("active", "onActive")
    m.play = invalid
    m.fromRows = false ' what was opened last, to return to it
    m.seasonList = []
    m.main = invalid
    m.cast = invalid
    m.similar = invalid
end sub

' Also runs after playback ends, so Resume and the watched marks are current
sub onActive()
    api("GET", "/Items/" + m.top.params.id + "?userId=" + m.global.userId, "onItem")
    if m.item = invalid then m.acts.setFocus(true)
end sub

sub onItem(event as object)
    r = event.getData()
    if not r.ok or r.json = invalid
        m.title.text = "Could not load this title."
        return
    end if
    first = m.item = invalid
    m.item = r.json
    m.title.text = m.item.Name
    if m.item.Type = "Episode" then m.title.text = str0(m.item.SeriesName)
    m.meta.text = metaLine(m.item)
    m.over.text = str0(m.item.Overview)
    m.bg.uri = backdropUrl(m.item)
    m.series = ""
    if m.item.Type = "Series"
        m.series = m.item.Id
        api("GET", "/Shows/NextUp?limit=1&enableResumable=true&seriesId=" + m.series + "&userId=" + m.global.userId, "onNext")
    else
        m.play = m.item
        if m.item.Type = "Episode" then m.series = str0(m.item.SeriesId)
        buttons()
    end if
    if first and m.series <> ""
        api("GET", "/Shows/" + m.series + "/Seasons?userId=" + m.global.userId, "onSeasons")
    else if m.series <> ""
        loadEpisodes()
    end if
    if first
        m.cast = castRow()
        showRows()
        api("GET", "/Items/" + m.item.Id + "/Similar?limit=18&fields=ProductionYear&userId=" + m.global.userId, "onSimilar")
    end if
    if not first
        if m.fromRows or m.rows.isInFocusChain() then m.rows.setFocus(true) else m.acts.setFocus(true)
    end if
end sub

sub onNext(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") and r.json.Items.count() > 0 then m.play = r.json.Items[0]
    buttons()
end sub

sub buttons()
    u = m.item.UserData
    if u = invalid then u = {}
    list = []
    m.does = []
    if m.play <> invalid
        code = ""
        if m.item.Type = "Series" then code = " " + episodeCode(m.play)
        if startOf(m.play) <> "0"
            list.push("Resume" + code)
            m.does.push("resume")
            list.push("From start")
            m.does.push("start")
        else
            list.push("Play" + code)
            m.does.push("start")
        end if
    end if
    if m.play <> invalid
        list.push("Watch party")
        m.does.push("party")
    end if
    ' only trailers kept with the movie: Roku has no way to play YouTube's
    if num0(m.item.LocalTrailerCount) > 0
        list.push("Trailer")
        m.does.push("trailer")
    end if
    if u.Likes = true then list.push("✓ Watchlist") else list.push("+ Watchlist")
    m.does.push("list")
    if u.IsFavorite = true then list.push("✓ Favorite") else list.push("+ Favorite")
    m.does.push("fav")
    if u.Played = true then list.push("✓ Watched") else list.push("Mark watched")
    m.does.push("played")
    m.acts.buttons = list
end sub

function startOf(it as object) as string
    if it.UserData = invalid or it.UserData.PlaybackPositionTicks = invalid then return "0"
    return str0(it.UserData.PlaybackPositionTicks)
end function

sub onAct()
    m.fromRows = false
    what = m.does[m.acts.selected]
    uid = "?userId=" + m.global.userId
    if what = "resume"
        openScreen("PlayerScreen", { id: m.play.Id, start: startOf(m.play) })
    else if what = "start"
        openScreen("PlayerScreen", { id: m.play.Id, start: "0" })
    else if what = "party"
        openScreen("PlayerScreen", { id: m.play.Id, start: "0", party: true })
    else if what = "trailer"
        api("GET", "/Items/" + m.item.Id + "/LocalTrailers" + uid, "onTrailers")
    else if what = "list"
        if m.item.UserData.Likes = true
            api("DELETE", "/UserItems/" + m.item.Id + "/Rating" + uid, "onToggled")
        else
            api("POST", "/UserItems/" + m.item.Id + "/Rating" + uid + "&likes=true", "onToggled")
        end if
    else if what = "fav"
        verb = "POST"
        if m.item.UserData.IsFavorite = true then verb = "DELETE"
        api(verb, "/UserFavoriteItems/" + m.item.Id + uid, "onToggled")
    else if what = "played"
        verb = "POST"
        if m.item.UserData.Played = true then verb = "DELETE"
        api(verb, "/UserPlayedItems/" + m.item.Id + uid, "onToggled")
    end if
end sub

sub onTrailers(event as object)
    r = event.getData()
    if r.ok and type(r.json) = "roArray" and r.json.count() > 0 then openScreen("PlayerScreen", { id: r.json[0].Id, start: "0" })
end sub

sub onToggled(event as object)
    if event.getData().ok then onActive()
end sub

sub onSeasons(event as object)
    r = event.getData()
    if not r.ok or not has(r.json, "Items") or r.json.Items.count() = 0 then return
    m.seasonList = r.json.Items
    pick = 0
    want = str0(m.item.SeasonId)
    if want = "" and m.play <> invalid then want = str0(m.play.SeasonId)
    names = []
    for i = 0 to m.seasonList.count() - 1
        s = m.seasonList[i]
        names.push(s.Name)
        if want <> "" and s.Id = want then pick = i
        if want = "" and pick = 0 and i > 0 and num0(m.seasonList[0].IndexNumber) = 0 then pick = 1 ' skip Specials
    end for
    m.seasons.buttons = names
    m.seasons.current = pick
    m.seasons.index = pick
    m.seasons.visible = names.count() > 1
    loadEpisodes()
end sub

sub onSeason()
    m.seasons.current = m.seasons.selected
    loadEpisodes()
end sub

sub loadEpisodes()
    if m.seasonList.count() = 0 then return
    s = m.seasonList[m.seasons.current]
    api("GET", "/Shows/" + m.series + "/Episodes?fields=Overview&seasonId=" + s.Id + "&userId=" + m.global.userId, "onEpisodes", invalid, { season: s.Id })
end sub

sub onEpisodes(event as object)
    r = event.getData()
    if event.getRoSGNode().context.season <> m.seasonList[m.seasons.current].Id then return
    if not r.ok or not has(r.json, "Items") then return
    list = r.json.Items
    row = toRow("Episodes", list, "wide")
    at = 0
    for i = 0 to list.count() - 1
        n = row.getChild(i)
        n.title = str0(list[i].IndexNumber) + ". " + str0(list[i].Name)
        n.subtitle = minutes(list[i].RunTimeTicks)
        if m.play <> invalid and list[i].Id = m.play.Id then at = i
    end for
    if m.play = invalid and list.count() > 0 ' a show nobody has started yet
        m.play = list[0]
        buttons()
    end if
    showRow(row, [340, 268], 330, at)
end sub

sub onSimilar(event as object)
    r = event.getData()
    if r.ok and has(r.json, "Items") and r.json.Items.count() > 0 then m.similar = { row: toRow("More Like This", r.json.Items, "poster"), size: [180, 346], height: 400 }
    showRows()
end sub

sub showRow(row as object, size as object, height as integer, at as integer)
    m.main = { row: row, size: size, height: height, at: at }
    showRows()
end sub

' Episodes first, then the cast, then similar titles
sub showRows()
    if m.item = invalid then return
    root = CreateObject("roSGNode", "ContentNode")
    sizes = []
    heights = []
    for each r in [m.main, m.cast, m.similar]
        if r <> invalid
            root.appendChild(r.row)
            sizes.push(r.size)
            heights.push(r.height)
        end if
    end for
    if sizes.count() = 0 then return
    had = m.rows.isInFocusChain()
    was = m.rows.rowItemFocused
    m.rows.rowItemSize = sizes
    m.rows.rowHeights = heights
    m.rows.content = root
    if had and was <> invalid and was.count() = 2 and was[0] < sizes.count()
        m.rows.jumpToRowItem = was
    else if m.main <> invalid and m.main.at > 0
        m.rows.jumpToRowItem = [0, m.main.at]
    end if
end sub

function castRow() as object
    row = CreateObject("roSGNode", "ContentNode")
    row.title = "Cast"
    if not has(m.item, "People") then return invalid
    for each p in m.item.People
        if (p.Type = "Actor" or p.Type = "GuestStar") and row.getChildCount() < 20
            n = CreateObject("roSGNode", "ContentNode")
            n.addFields({ itemId: p.Id, itemType: "Person", subtitle: str0(p.Role), progress: 0, played: false, unplayed: 0, startTicks: "0", backdrop: "", meta: "" })
            n.title = str0(p.Name)
            if str0(p.PrimaryImageTag) <> "" then n.HDPosterUrl = image(p.Id, "Primary", p.PrimaryImageTag, 300, 450)
            row.appendChild(n)
        end if
    end for
    if row.getChildCount() = 0 then return invalid
    return { row: row, size: [180, 346], height: 400 }
end function

sub onCard()
    m.fromRows = true
    at = m.rows.rowItemSelected
    c = m.rows.content.getChild(at[0]).getChild(at[1])
    if c = invalid then return
    if c.itemType = "Episode"
        openScreen("PlayerScreen", { id: c.itemId, start: c.startTicks })
    else
        openCard(c)
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    hasRow = m.rows.content <> invalid
    if key = "down"
        if m.acts.hasFocus() and m.seasons.visible then return m.seasons.setFocus(true)
        if (m.acts.hasFocus() or m.seasons.hasFocus()) and hasRow then return m.rows.setFocus(true)
    else if key = "up"
        if m.rows.isInFocusChain() and m.seasons.visible then return m.seasons.setFocus(true)
        if m.rows.isInFocusChain() or m.seasons.hasFocus() then return m.acts.setFocus(true)
    end if
    return false
end function
