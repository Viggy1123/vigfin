sub init()
    m.box = m.top.findNode("box")
    m.top.focusable = true
    m.top.observeField("focusedChild", "paint")
end sub

sub draw()
    m.box.removeChildrenIndex(m.box.getChildCount(), 0)
    x = 0
    for each text in m.top.buttons
        g = m.box.createChild("Group")
        back = g.createChild("Rectangle")
        label = g.createChild("Label")
        label.font = "font:SmallBoldSystemFont"
        label.text = text
        label.height = 60
        label.vertAlign = "center"
        label.translation = [28, 0]
        w = label.boundingRect().width + 56
        back.width = w
        back.height = 60
        g.translation = [x, 0]
        x = x + w + 14
    end for
    if m.top.index >= m.top.buttons.count() then m.top.index = 0
    paint()
end sub

sub paint()
    focused = m.top.hasFocus()
    n = m.box.getChildCount()
    for i = 0 to n - 1
        g = m.box.getChild(i)
        back = g.getChild(0)
        label = g.getChild(1)
        if focused and i = m.top.index
            back.color = "#F4F4F6"
            label.color = "#000000"
        else if i = m.top.current
            back.color = "#FFFFFF40"
            label.color = "#F4F4F6"
        else
            back.color = "#FFFFFF1C"
            label.color = "#D5D5DE"
        end if
    end for
    ' long rows (many seasons) slide so the focused button stays on screen
    if n > 0 and m.top.index < n
        g = m.box.getChild(m.top.index)
        right = g.translation[0] + g.getChild(0).width
        if right > 1740 then m.box.translation = [1740 - right, 0] else m.box.translation = [0, 0]
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "left" and m.top.index > 0
        m.top.index = m.top.index - 1
        return true
    else if key = "right" and m.top.index < m.top.buttons.count() - 1
        m.top.index = m.top.index + 1
        return true
    else if key = "OK"
        m.top.selected = m.top.index
        return true
    end if
    return key = "left" or key = "right"
end function
