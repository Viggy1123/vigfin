sub init()
    m.list = m.top.findNode("list")
    m.note = m.top.findNode("note")
    m.list.observeField("itemSelected", "onPick")
    m.top.observeField("active", "onActive")
end sub

sub onActive()
    m.list.setFocus(true)
    loadChannels()
end sub

sub channelsReady()
    root = CreateObject("roSGNode", "ContentNode")
    for each c in m.channels
        i = channelInfo(c)
        n = root.createChild("ContentNode")
        n.addFields({ channelId: c.Id, number: i.number, nowTitle: i.nowTitle, nowInfo: i.nowInfo, nextInfo: i.nextInfo })
        n.title = i.name
        n.HDPosterUrl = i.logo
    end for
    at = m.list.itemFocused
    m.list.content = root
    if at > 0 and at < m.channels.count() then m.list.jumpToItem = at
    m.note.visible = m.channels.count() = 0
    m.note.text = "No channels yet. Channels added in Jellyfin show up here."
end sub

sub onPick()
    c = m.list.content.getChild(m.list.itemSelected)
    if c <> invalid then openScreen("PlayerScreen", { id: c.channelId, live: true })
end sub
