sub onContent()
    c = m.top.itemContent
    if c = invalid then return
    m.top.findNode("number").text = c.number
    m.top.findNode("logo").uri = c.HDPosterUrl
    m.top.findNode("now").text = c.nowTitle
    m.top.findNode("when").text = c.nowInfo
    m.top.findNode("next").text = c.nextInfo
end sub
