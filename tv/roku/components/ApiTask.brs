sub init()
    m.top.functionName = "send"
end sub

sub send()
    r = m.top.request
    http = CreateObject("roUrlTransfer")
    http.SetCertificatesFile("common:/certs/ca-bundle.crt")
    http.InitClientCertificates()
    http.RetainBodyOnError(true)
    http.EnableEncodings(true)
    http.SetUrl(r.url)
    if r.auth <> "" then http.AddHeader("Authorization", r.auth)
    if r.cookie <> invalid and r.cookie <> "" then http.AddHeader("Cookie", r.cookie)
    http.SetRequest(r.method)
    port = CreateObject("roMessagePort")
    http.SetMessagePort(port)
    if r.method = "GET"
        ok = http.AsyncGetToString()
    else
        http.AddHeader("Content-Type", "application/json")
        ok = http.AsyncPostFromString(r.body)
    end if
    status = 0
    json = invalid
    cookie = ""
    patience = 30000
    if r.wait <> invalid then patience = r.wait
    if ok
        msg = wait(patience, port)
        if type(msg) = "roUrlEvent"
            status = msg.GetResponseCode()
            for each h in msg.GetResponseHeadersArray()
                for each key in h
                    if LCase(key) = "set-cookie" and Instr(1, h[key], "connect.sid=") = 1 then cookie = h[key].Split(";")[0]
                end for
            end for
            text = msg.GetString()
            if text <> "" then json = ParseJson(text)
        else
            http.AsyncCancel()
        end if
    end if
    m.top.result = { ok: status >= 200 and status < 300, status: status, json: json, cookie: cookie }
end sub
