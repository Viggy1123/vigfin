' Server time and names, shared by everything that has to do with watch parties.

function nowMs() as double
    d = CreateObject("roDateTime")
    return d.AsSeconds() * 1000# + d.GetMilliseconds()
end function

' "Ann", "Ann and Bob" or "5 people"
function nameList(list as object) as string
    n = list.count()
    if n = 0 then return ""
    if n = 1 then return list[0]
    if n > 3 then return n.ToStr() + " people"
    text = list[0]
    for i = 1 to n - 2
        text = text + ", " + list[i]
    end for
    return text + " and " + list[n - 1]
end function

function clockTime(seconds as dynamic) as string
    s = Int(seconds)
    if s < 0 then s = 0
    text = two(s mod 60)
    mins = s \ 60
    if mins < 60 then return mins.ToStr() + ":" + text
    return (mins \ 60).ToStr() + ":" + two(mins mod 60) + ":" + text
end function

function two(n as integer) as string
    if n < 10 then return "0" + n.ToStr()
    return n.ToStr()
end function
