' Shared by every screen: requests, image addresses, and turning Jellyfin items into list content.

function authHeader() as string
    g = m.global
    h = "MediaBrowser Client=" + Quote() + "Vigfin" + Quote() + ", Device=" + Quote() + "Vigfin Roku" + Quote()
    h = h + ", DeviceId=" + Quote() + g.deviceId + Quote() + ", Version=" + Quote() + "1.0.0" + Quote()
    if g.token <> "" then h = h + ", Token=" + Quote() + g.token + Quote()
    return h
end function

function Quote() as string
    return Chr(34)
end function

' Calls the screen's sub named by "callback" with the node event; read event.getData() and event.getRoSGNode().context
sub api(method as string, path as string, callback as string, body = invalid as dynamic, context = {} as object)
    task = CreateObject("roSGNode", "ApiTask")
    text = ""
    if body <> invalid then text = FormatJson(body)
    base = "/jf"
    if Left(path, 1) <> "/" then base = "/" ' another service behind the same address
    r = { method: method, url: m.global.server + base + path, auth: authHeader(), body: text }
    if Left(path, 6) = "seerr/"
        ' requests have a sign-in of their own, kept in a cookie
        r.auth = ""
        r.cookie = m.global.seerr
        r.wait = 10000
    else if Left(path, 6) = "smart/"
        r.cookie = m.global.seerr ' it asks both services
    end if
    task.request = r
    task.context = context
    if callback = ""
        ' nobody waits for the answer, and the screen may be closing: park it on the scene so it still gets sent
        parked = m.top.getScene().findNode("tasks")
        for i = parked.getChildCount() - 1 to 0 step -1
            if parked.getChild(i).state = "stop" or parked.getChild(i).state = "done" then parked.removeChildIndex(i)
        end for
        parked.appendChild(task)
        task.control = "RUN"
        return
    end if
    task.observeField("result", callback)
    ' keep running tasks referenced, and drop finished ones
    if m.apiTasks = invalid then m.apiTasks = []
    kept = []
    for each t in m.apiTasks
        if t.state = "run" or t.state = "init" then kept.push(t)
    end for
    kept.push(task)
    m.apiTasks = kept
    task.control = "RUN"
end sub

function esc(s as string) as string
    return s.EncodeUriComponent()
end function

function str0(v as dynamic) as string
    if v = invalid then return ""
    if GetInterface(v, "ifString") <> invalid then return v
    if GetInterface(v, "ifInt") <> invalid or GetInterface(v, "ifLongInt") <> invalid then return v.ToStr()
    if GetInterface(v, "ifFloat") <> invalid or GetInterface(v, "ifDouble") <> invalid then return v.ToStr()
    return ""
end function

function num0(v as dynamic) as double
    if v = invalid then return 0
    if GetInterface(v, "ifString") <> invalid then return Val(v)
    return v
end function

function has(a as dynamic, key as string) as boolean
    return a <> invalid and a[key] <> invalid
end function

function image(id as string, kind as string, tag as string, w as integer, h as integer) as string
    n = kind
    if kind = "Backdrop" then n = "Backdrop/0"
    return m.global.server + "/jf/Items/" + id + "/Images/" + n + "?format=Jpg&quality=85&fillWidth=" + w.ToStr() + "&fillHeight=" + h.ToStr() + "&tag=" + tag
end function

function posterUrl(it as object) as string
    if has(it.ImageTags, "Primary") and it.Type <> "Episode" then return image(it.Id, "Primary", it.ImageTags.Primary, 300, 450)
    if has(it, "SeriesId") and has(it, "SeriesPrimaryImageTag") then return image(it.SeriesId, "Primary", it.SeriesPrimaryImageTag, 300, 450)
    return ""
end function

function wideUrl(it as object) as string
    if it.Type = "Episode"
        if has(it.ImageTags, "Primary") then return image(it.Id, "Primary", it.ImageTags.Primary, 480, 270)
    else if has(it.ImageTags, "Thumb")
        return image(it.Id, "Thumb", it.ImageTags.Thumb, 480, 270)
    end if
    if has(it, "BackdropImageTags") and it.BackdropImageTags.count() > 0 then return image(it.Id, "Backdrop", it.BackdropImageTags[0], 480, 270)
    return ""
end function

function backdropUrl(it as object) as string
    if has(it, "BackdropImageTags") and it.BackdropImageTags.count() > 0 then return image(it.Id, "Backdrop", it.BackdropImageTags[0], 1280, 720)
    if has(it, "ParentBackdropItemId") and has(it, "ParentBackdropImageTags") and it.ParentBackdropImageTags.count() > 0 then return image(it.ParentBackdropItemId, "Backdrop", it.ParentBackdropImageTags[0], 1280, 720)
    return ""
end function

function minutes(ticks as dynamic) as string
    n = Int(num0(ticks) / 600000000 + 0.5)
    if n <= 0 then return ""
    if n < 60 then return n.ToStr() + "m"
    return Int(n / 60).ToStr() + "h " + (n mod 60).ToStr() + "m"
end function

' "8:05 PM", from a date already in local time
function timeText(d as object) as string
    h = d.GetHours()
    half = " AM"
    if h >= 12 then half = " PM"
    h = h mod 12
    if h = 0 then h = 12
    mm = d.GetMinutes().ToStr()
    if Len(mm) = 1 then mm = "0" + mm
    return h.ToStr() + ":" + mm + half
end function

function episodeCode(it as object) as string
    return "S" + str0(it.ParentIndexNumber) + ":E" + str0(it.IndexNumber)
end function

function metaLine(it as object) as string
    parts = []
    if it.Type = "Episode" then parts.push(episodeCode(it) + " " + str0(it.Name))
    if num0(it.CommunityRating) > 0 then parts.push("★ " + str0(Int(it.CommunityRating * 10 + 0.5) / 10))
    if str0(it.ProductionYear) <> "" then parts.push(str0(it.ProductionYear))
    if str0(it.OfficialRating) <> "" then parts.push(it.OfficialRating)
    if it.Type <> "Series" and minutes(it.RunTimeTicks) <> "" then parts.push(minutes(it.RunTimeTicks))
    if has(it, "Genres") and it.Genres.count() > 0 then parts.push(it.Genres[0])
    return parts.Join("   ")
end function

' kind: "wide" or "poster"
function toNode(it as object, kind as string) as object
    n = CreateObject("roSGNode", "ContentNode")
    title = str0(it.Name)
    subtitle = str0(it.ProductionYear)
    if it.Type = "Episode"
        subtitle = episodeCode(it) + "  " + title
        title = str0(it.SeriesName)
    end if
    pct = 0
    ticks = 0&
    played = false
    unplayed = 0
    if it.UserData <> invalid
        pct = num0(it.UserData.PlayedPercentage) / 100
        if it.UserData.PlaybackPositionTicks <> invalid then ticks = it.UserData.PlaybackPositionTicks
        played = it.UserData.Played = true
        unplayed = Int(num0(it.UserData.UnplayedItemCount))
    end if
    url = posterUrl(it)
    if kind = "wide" then url = wideUrl(it)
    n.addFields({ itemId: it.Id, itemType: it.Type, subtitle: subtitle, progress: pct, played: played, unplayed: unplayed, startTicks: str0(ticks), backdrop: backdropUrl(it), meta: metaLine(it) })
    n.title = title
    n.HDPosterUrl = url
    n.description = str0(it.Overview)
    return n
end function

' A title from Seerr, which may not be on the server yet
function askNode(r as object) as object
    n = CreateObject("roSGNode", "ContentNode")
    title = str0(r.title)
    day = str0(r.releaseDate)
    if r.mediaType = "tv"
        title = str0(r.name)
        day = str0(r.firstAirDate)
    end if
    status = 0
    itemId = str0(r.id)
    kind = "seerr:" + r.mediaType
    if r.mediaInfo <> invalid
        status = Int(num0(r.mediaInfo.status))
        if status = 5 and str0(r.mediaInfo.jellyfinMediaId) <> ""
            itemId = r.mediaInfo.jellyfinMediaId ' already here: open the real page
            kind = "Movie"
        end if
    end if
    parts = [Left(day, 4), statusLabel(status)]
    if parts[0] = "" then parts.shift()
    if parts.count() > 0 and parts[parts.count() - 1] = "" then parts.pop()
    subtitle = parts.Join("  ")
    meta = subtitle
    if num0(r.voteAverage) > 0 then meta = "★ " + str0(Int(r.voteAverage * 10 + 0.5) / 10) + "   " + subtitle
    n.addFields({ itemId: itemId, itemType: kind, subtitle: subtitle, progress: 0, played: false, unplayed: 0, startTicks: "0", backdrop: tmdb(r.backdropPath, "w1280"), meta: meta })
    n.title = title
    n.HDPosterUrl = tmdb(r.posterPath, "w342")
    n.description = str0(r.overview)
    return n
end function

function tmdb(path as dynamic, size as string) as string
    if str0(path) = "" then return ""
    return "https://image.tmdb.org/t/p/" + size + path
end function

function statusLabel(status as integer) as string
    if status = 2 then return "Requested"
    if status = 3 then return "Processing"
    if status = 4 then return "Partially available"
    if status = 5 then return "Available"
    return ""
end function

' Opens whatever a picture stands for
sub openCard(c as object)
    if Left(c.itemType, 6) = "seerr:"
        openScreen("RequestScreen", { id: c.itemId, mediaType: Mid(c.itemType, 7) })
    else if c.itemType = "BoxSet"
        openScreen("GridScreen", { title: c.title, collection: c.itemId })
    else if c.itemType = "Person"
        openScreen("GridScreen", { title: c.title, person: c.itemId })
    else
        openScreen("DetailScreen", { id: c.itemId })
    end if
end sub

function toRow(title as string, items as object, kind as string) as object
    row = CreateObject("roSGNode", "ContentNode")
    row.title = title
    row.addFields({ kind: kind })
    for each it in items
        row.appendChild(toNode(it, kind))
    end for
    return row
end function

sub openScreen(name as string, params = {} as object, replace = false as boolean)
    m.top.open = { screen: name, params: params, replace: replace }
end sub
