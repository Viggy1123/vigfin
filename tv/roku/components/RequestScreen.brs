sub init()
    for each id in ["bg", "title", "meta", "over", "streaming", "acts", "note", "menu"]
        m[id] = m.top.findNode(id)
    end for
    m.acts.observeField("selected", "onAct")
    m.menu.observeField("selected", "onChoice")
    m.menu.observeField("closed", "closeMenu")
    m.top.observeField("active", "onActive")
    m.does = []
    m.busy = false
end sub

sub onActive()
    m.acts.setFocus(true)
    load()
end sub

sub load()
    api("GET", "seerr/api/v1/" + m.top.params.mediaType + "/" + m.top.params.id, "onTitle")
end sub

sub onTitle(event as object)
    r = event.getData()
    if not r.ok or r.json = invalid
        m.title.text = "Could not load this title."
        return
    end if
    d = r.json
    m.d = d
    tv = m.top.params.mediaType = "tv"
    d["mediaType"] = m.top.params.mediaType
    card = askNode(d)
    m.title.text = card.title
    parts = []
    if num0(d.voteAverage) > 0 then parts.push("★ " + str0(Int(d.voteAverage * 10 + 0.5) / 10))
    day = str0(d.releaseDate) + str0(d.firstAirDate)
    if day <> "" then parts.push(Left(day, 4))
    if num0(d.runtime) > 0 then parts.push(str0(d.runtime) + " min")
    if tv and num0(d.numberOfSeasons) = 1 then parts.push("1 season")
    if tv and num0(d.numberOfSeasons) > 1 then parts.push(str0(d.numberOfSeasons) + " seasons")
    if has(d, "genres") and d.genres.count() > 0 then parts.push(d.genres[0].name)
    m.meta.text = parts.Join("   ")
    m.over.text = card.description
    m.bg.uri = card.backdrop
    m.streaming.text = streamingOn(d)
    buttons(d, tv)
end sub

function streamingOn(d as object) as string
    names = []
    if has(d, "watchProviders")
        for each w in d.watchProviders
            if w.iso_3166_1 = "US" and w.flatrate <> invalid
                for each p in w.flatrate
                    if names.count() < 4 then names.push(p.name)
                end for
            end if
        end for
    end if
    if names.count() = 0 then return ""
    return "Streaming on " + names.Join(", ")
end function

sub buttons(d as object, tv as boolean)
    status = 0
    m.jellyfinId = ""
    if d.mediaInfo <> invalid
        status = Int(num0(d.mediaInfo.status))
        m.jellyfinId = str0(d.mediaInfo.jellyfinMediaId)
    end if
    have = (status = 4 or status = 5) and m.jellyfinId <> ""
    m.whole = status <= 1 or status = 7 ' nothing here or asked for yet
    m.missing = []
    if tv then m.missing = missingSeasons(d)
    list = []
    m.does = []
    if have
        list.push("Watch now")
        m.does.push("watch")
    end if
    if m.whole
        list.push("Request")
        m.does.push("ask")
    else if m.missing.count() > 0
        list.push("Request more seasons")
        m.does.push("ask")
    else if not have
        list.push(statusLabel(status))
        m.does.push("")
    end if
    m.acts.buttons = list
end sub

' Seasons that are not on the server and nobody asked for
function missingSeasons(d as object) as object
    taken = {}
    if d.mediaInfo <> invalid
        if d.mediaInfo.seasons <> invalid
            for each s in d.mediaInfo.seasons
                if s.status >= 2 and s.status <= 5 then taken[str0(s.seasonNumber)] = true
            end for
        end if
        if d.mediaInfo.requests <> invalid
            for each r in d.mediaInfo.requests
                ' 3: declined, 4: failed
                if r.status <> 3 and r.status <> 4 and r.seasons <> invalid
                    for each s in r.seasons
                        taken[str0(s.seasonNumber)] = true
                    end for
                end if
            end for
        end if
    end if
    out = []
    if d.seasons = invalid then return out
    for each s in d.seasons
        if s.seasonNumber > 0 and taken[str0(s.seasonNumber)] = invalid then out.push(s)
    end for
    return out
end function

sub onAct()
    what = m.does[m.acts.selected]
    if what = "watch"
        openScreen("DetailScreen", { id: m.jellyfinId })
    else if what = "ask" and not m.busy
        if m.missing.count() = 0
            request(invalid)
            return
        end if
        list = []
        m.choices = []
        if m.missing.count() > 1
            all = []
            for each s in m.missing
                all.push(s.seasonNumber)
            end for
            label = "All seasons"
            if not m.whole then label = "All " + all.count().ToStr() + " missing seasons"
            list.push({ label: label })
            m.choices.push(all)
        end if
        for each s in m.missing
            label = "Season " + str0(s.seasonNumber)
            if num0(s.episodeCount) > 0 then label = label + " (" + str0(s.episodeCount) + " episodes)"
            list.push({ label: label })
            m.choices.push([s.seasonNumber])
        end for
        m.menu.title = "Request"
        m.menu.options = list
        m.menu.visible = true
        m.menu.setFocus(true)
    end if
end sub

sub onChoice()
    c = m.choices[m.menu.selected]
    closeMenu()
    request(c)
end sub

sub closeMenu()
    m.menu.visible = false
    m.acts.setFocus(true)
end sub

sub request(seasons as dynamic)
    m.busy = true
    m.note.text = "Requesting"
    body = { "mediaType": m.top.params.mediaType, "mediaId": Int(Val(m.top.params.id)) }
    if m.top.params.mediaType = "tv"
        body["seasons"] = "all"
        if seasons <> invalid then body["seasons"] = seasons
    end if
    api("POST", "seerr/api/v1/request", "onRequested", body)
end sub

sub onRequested(event as object)
    m.busy = false
    if event.getData().ok
        m.note.text = "Requested"
        load()
    else
        m.note.text = "The request did not go through."
    end if
end sub
