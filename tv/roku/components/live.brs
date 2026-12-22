' Channel list with what is on now and next, shared by the guide and the player.

sub loadChannels()
    api("GET", "/LiveTv/Channels?enableImages=true&userId=" + m.global.userId, "gotChannels")
end sub

sub gotChannels(event as object)
    r = event.getData()
    m.channels = []
    if r.ok and has(r.json, "Items") then m.channels = r.json.Items
    for each c in m.channels
        c.order = num0(c.ChannelNumber)
    end for
    m.channels.SortBy("order")
    if m.channels.count() = 0
        channelsReady()
        return
    end if
    ids = []
    for each c in m.channels
        ids.push(c.Id)
    end for
    now = CreateObject("roDateTime")
    later = CreateObject("roDateTime")
    later.FromSeconds(now.AsSeconds() + 6 * 3600)
    api("POST", "/LiveTv/Programs", "gotPrograms", { "UserId": m.global.userId, "ChannelIds": ids, "MinEndDate": now.ToISOString(), "MaxStartDate": later.ToISOString(), "SortBy": ["StartDate"], "EnableTotalRecordCount": false })
end sub

sub gotPrograms(event as object)
    r = event.getData()
    by = {}
    if r.ok and has(r.json, "Items")
        for each p in r.json.Items
            if by[p.ChannelId] = invalid then by[p.ChannelId] = []
            if by[p.ChannelId].count() < 2 then by[p.ChannelId].push(p)
        end for
    end if
    for each c in m.channels
        c.programs = by[c.Id]
    end for
    channelsReady()
end sub

function clockOf(iso as string) as string
    d = CreateObject("roDateTime")
    d.FromISO8601String(iso)
    d.ToLocalTime()
    h = d.GetHours()
    half = " AM"
    if h >= 12 then half = " PM"
    h = h mod 12
    if h = 0 then h = 12
    mm = d.GetMinutes().ToStr()
    if Len(mm) = 1 then mm = "0" + mm
    return h.ToStr() + ":" + mm + half
end function

function programName(p as object) as string
    if str0(p.EpisodeTitle) <> "" then return str0(p.Name) + ": " + p.EpisodeTitle
    return str0(p.Name)
end function

' { number, name, logo, nowTitle, nowInfo, nextInfo }
function channelInfo(c as object) as object
    o = { number: str0(c.ChannelNumber), name: str0(c.Name), logo: "", nowTitle: str0(c.Name), nowInfo: "", nextInfo: "" }
    if has(c.ImageTags, "Primary") then o.logo = m.global.server + "/jf/Items/" + c.Id + "/Images/Primary?format=Png&fillHeight=144&tag=" + c.ImageTags.Primary
    if c.programs <> invalid and c.programs.count() > 0
        p = c.programs[0]
        o.nowTitle = programName(p)
        o.nowInfo = o.name + "   " + clockOf(p.StartDate) + " to " + clockOf(p.EndDate)
        if c.programs.count() > 1 then o.nextInfo = "Next at " + clockOf(c.programs[1].StartDate) + ": " + str0(c.programs[1].Name)
    end if
    return o
end function
