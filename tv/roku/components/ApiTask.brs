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
    http.AddHeader("Authorization", r.auth)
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
    if ok
        msg = wait(30000, port)
        if type(msg) = "roUrlEvent"
            status = msg.GetResponseCode()
            text = msg.GetString()
            if text <> "" then json = ParseJson(text)
        else
            http.AsyncCancel()
        end if
    end if
    m.top.result = { ok: status >= 200 and status < 300, status: status, json: json }
end sub
