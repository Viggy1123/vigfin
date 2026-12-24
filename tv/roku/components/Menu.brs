sub init()
    m.list = m.top.findNode("list")
    m.shown = 11
    m.first = 0
    m.top.focusable = true
end sub

sub onOptions()
    m.top.findNode("title").text = m.top.title
    m.top.index = 0
    for i = 0 to m.top.options.count() - 1
        if m.top.options[i].on = true then m.top.index = i
    end for
    m.first = m.top.index - 5
    draw()
end sub

sub draw()
    all = m.top.options
    n = all.count()
    at = m.top.index
    if at < m.first then m.first = at
    if at > m.first + m.shown - 1 then m.first = at - m.shown + 1
    if m.first > n - m.shown then m.first = n - m.shown
    if m.first < 0 then m.first = 0
    m.list.removeChildrenIndex(m.list.getChildCount(), 0)
    last = m.first + m.shown - 1
    if last > n - 1 then last = n - 1
    for i = m.first to last
        o = all[i]
        g = m.list.createChild("Group")
        g.translation = [0, (i - m.first) * 76]
        back = g.createChild("Rectangle")
        back.width = 600
        back.height = 68
        label = g.createChild("Label")
        label.font = "font:SmallBoldSystemFont"
        label.height = 68
        label.vertAlign = "center"
        x = 20
        if str1(o.icon) <> ""
            p = g.createChild("Poster")
            p.uri = o.icon
            p.width = 48
            p.height = 48
            p.translation = [20, 10]
            x = 88
        end if
        label.translation = [x, 0]
        label.width = 580 - x - 40
        label.text = o.label
        if o.on = true
            tick = g.createChild("Label")
            tick.font = "font:SmallBoldSystemFont"
            tick.height = 68
            tick.vertAlign = "center"
            tick.translation = [548, 0]
            tick.text = "✓"
        end if
        if i = at
            back.color = "#F4F4F6"
            label.color = "#000000"
            if o.on = true then tick.color = "#000000"
        else
            back.color = "#FFFFFF00"
            label.color = "#D5D5DE"
            if o.on = true then tick.color = "#D5D5DE"
        end if
    end for
end sub

function str1(v as dynamic) as string
    if v = invalid then return ""
    return v
end function

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return key <> "back"
    n = m.top.options.count()
    if key = "up" and m.top.index > 0
        m.top.index = m.top.index - 1
        draw()
    else if key = "down" and m.top.index < n - 1
        m.top.index = m.top.index + 1
        draw()
    else if key = "OK" and n > 0
        m.top.selected = m.top.index
    else if key = "back" or key = "left" or key = "options"
        m.top.closed = true
    end if
    return true
end function
