sub init()
    for each id in ["back", "name", "pic", "track", "bar", "tickBack", "tick", "title", "sub"]
        m[id] = m.top.findNode(id)
    end for
end sub

sub onContent()
    c = m.top.itemContent
    if c = invalid then return
    m.pic.uri = c.HDPosterUrl
    m.name.text = c.title
    m.title.text = c.title
    m.sub.text = c.subtitle
    ' a check when watched, or how many episodes are left
    left = 0
    if c.unplayed <> invalid then left = c.unplayed
    if c.played = true
        m.tick.text = "✓"
        m.tickBack.color = "#000000CC"
    else if left > 99
        m.tick.text = "99+"
        m.tickBack.color = "#8B5CF6"
    else
        m.tick.text = left.ToStr()
        m.tickBack.color = "#8B5CF6"
    end if
    m.tick.visible = c.played = true or left > 0
    m.tickBack.visible = m.tick.visible
    layout()
end sub

sub onSize()
    layout()
end sub

sub layout()
    c = m.top.itemContent
    w = m.top.width
    h = m.top.height - 76 ' two lines of text under the picture
    if c = invalid or w <= 0 or h <= 0 then return
    m.back.width = w
    m.back.height = h
    m.pic.width = w
    m.pic.height = h
    m.name.translation = [10, 0]
    m.name.width = w - 20
    m.name.height = h
    m.title.translation = [0, h + 12]
    m.title.width = w
    m.sub.translation = [0, h + 44]
    m.sub.width = w
    m.tickBack.translation = [w - 60, 8]
    m.tick.translation = [w - 60, 8]
    on = c.progress > 0 and c.played <> true
    m.track.visible = on
    m.bar.visible = on
    if on
        m.track.translation = [12, h - 16]
        m.track.width = w - 24
        m.bar.translation = [12, h - 16]
        p = c.progress
        if p > 1 then p = 1
        m.bar.width = (w - 24) * p
    end if
end sub

sub onFocus()
    if m.top.focusPercent > 0.5 then m.title.color = "#F4F4F6" else m.title.color = "#A9A9B6"
end sub
