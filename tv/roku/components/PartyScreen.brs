sub init()
    for each id in ["text", "mine", "code", "note", "again"]
        m[id] = m.top.findNode(id)
    end for
    m.code.font.size = 90
    m.rows = []
    keys = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["Delete", "0"]]
    for i = 0 to 3
        r = m.top.findNode("row" + i.ToStr())
        r.buttons = keys[i]
        r.observeField("selected", "onKeypad")
        m.rows.push(r)
    end for
    m.mine.observeField("selected", "onMine")
    m.again.observeField("fire", "loadMine")
    m.party = m.global.party
    m.top.observeField("active", "onActive")
    m.top.observeField("visible", "onGone")
    m.typed = ""
    m.joining = ""
    m.found = []
end sub

sub onActive()
    m.party.observeField("status", "onStatus")
    m.party.observeField("over", "onOver")
    m.party.observeField("state", "onPicked")
    m.party.observeField("members", "onMembers")
    m.lobby = inside() and not picked()
    paint()
    if inside() then m.mine.setFocus(true) else m.rows[1].setFocus(true)
    m.rows[1].index = 1
    m.again.control = "start"
    loadMine()
end sub

sub onGone()
    if m.top.visible then return
    m.party.unobserveField("status")
    m.party.unobserveField("over")
    m.party.unobserveField("state")
    m.party.unobserveField("members")
    m.again.control = "stop"
end sub

function inside() as boolean
    return m.party.status = "on" or m.party.status = "lost"
end function

' Whether the party has something to watch already
function picked() as boolean
    item = m.party.state.item
    return item <> invalid and item <> ""
end function

sub onMembers()
    if inside() and not picked() then paint()
end sub

' The party picked its first video while this Roku waited here
sub onPicked()
    if m.lobby <> true or not inside() or not picked() then return
    m.lobby = false
    openScreen("PlayerScreen", { id: m.party.state.item, start: "0" }, true)
end sub

sub paint()
    in = inside()
    for each r in m.rows
        r.visible = not in
    end for
    m.code.visible = not in
    m.code.text = Left(m.typed + "······", 6)
    if in
        names = []
        for each p in m.party.members
            known = false
            for each n in names
                if n = p.name then known = true
            end for
            if p.online and p.id <> m.party.me and not known then names.push(p.name)
        end for
        who = nameList(names)
        if who = "" then who = "nobody else yet"
        m.text.text = "You are in party " + m.party.info.code + " with " + who + "."
        if picked()
            m.mine.buttons = ["Back to it", "Leave"]
        else
            m.text.text = m.text.text + " Nothing is picked yet. When someone does, it opens here by itself."
            m.mine.buttons = ["Leave"]
        end if
        m.mine.visible = true
    else
        m.text.text = "Type the code a friend gave you. To start a party yourself, open a movie or episode and choose Watch party."
        names = []
        for each f in m.found
            if f.startsAt <> invalid
                names.push(f.host + "'s planned party")
            else
                names.push("Join " + nameList(f.names))
            end if
        end for
        m.mine.buttons = names
        m.mine.visible = names.count() > 0
        if m.mine.hasFocus() and names.count() = 0 then m.rows[1].setFocus(true)
    end if
end sub

sub loadMine()
    if not inside() then api("GET", "watch-party/mine", "onFound")
end sub

sub onFound(event as object)
    r = event.getData()
    if not r.ok or type(r.json) <> "roArray" or inside() then return
    if FormatJson(r.json) = FormatJson(m.found) then return
    m.found = r.json
    paint()
end sub

sub onMine()
    i = m.mine.selected
    if inside()
        if i = 0 and picked()
            openScreen("PlayerScreen", { id: m.party.state.item, start: "0" })
        else
            m.party.ask = { act: "leave" }
            paint()
            m.rows[1].setFocus(true)
            loadMine()
        end if
    else if m.found[i] <> invalid
        join(m.found[i].code)
    end if
end sub

sub onKeypad(event as object)
    r = event.getRoSGNode()
    k = r.buttons[r.selected]
    typeKey(k)
end sub

sub typeKey(k as string)
    if m.joining <> "" then return
    m.note.text = ""
    if k = "Delete"
        if m.typed <> "" then m.typed = Left(m.typed, Len(m.typed) - 1)
    else if Len(m.typed) < 6
        m.typed = m.typed + k
    end if
    paint()
    if Len(m.typed) = 6 then join(m.typed)
end sub

sub join(code as string)
    m.joining = code
    m.note.text = ""
    m.party.ask = { act: "join", code: code }
end sub

sub onStatus()
    if m.joining = "" or m.party.status <> "on" then return
    m.joining = ""
    if not picked()
        m.lobby = true
        paint()
        m.mine.setFocus(true)
        return
    end if
    openScreen("PlayerScreen", { id: m.party.state.item, start: "0" }, true)
end sub

sub onOver()
    m.joining = ""
    m.typed = ""
    paint()
    m.note.text = m.party.over
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key.StartsWith("Lit_")
        k = Mid(key, 5)
        if k >= "0" and k <= "9" then typeKey(k)
        return true
    end if
    at = -1
    for i = 0 to 3
        if m.rows[i].hasFocus() then at = i
    end for
    if key = "down" and not inside()
        if m.mine.hasFocus() then return focusRow(0, 1)
        if at >= 0 and at < 3 then return focusRow(at + 1, m.rows[at].index)
    else if key = "up" and at >= 0
        if at > 0 then return focusRow(at - 1, m.rows[at].index)
        if m.mine.visible then return m.mine.setFocus(true)
    else if key = "back" and m.joining <> ""
        m.party.ask = { act: "leave" }
        m.joining = ""
    end if
    return false
end function

function focusRow(i as integer, col as integer) as boolean
    if col > m.rows[i].buttons.count() - 1 then col = m.rows[i].buttons.count() - 1
    m.rows[i].index = col
    return m.rows[i].setFocus(true)
end function
