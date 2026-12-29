import Toybox.Application.Storage;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.PersistedContent;

//! Calls to the server. They go over Bluetooth through the phone, so they only work with the phone nearby.
module Api {
    const TOKEN = "token";

    typedef Reply as Method(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void;

    function isPaired() as Boolean {
        return Storage.getValue(TOKEN) instanceof String;
    }

    function pair(reply as Reply) as Void {
        Communications.makeWebRequest(SERVER_URL + "/api/watch-app/pair", {}, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => { "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON, "Accept" => "application/json" },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, reply);
    }

    function items(reply as Reply) as Void {
        get("/api/watch-app/items", Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON, reply);
    }

    //! The watch stores the file itself; the reply holds what it made of it.
    function download(id as String, reply as Reply) as Void {
        get("/api/watch-app/items/" + id + ".fit", Communications.HTTP_RESPONSE_CONTENT_TYPE_FIT, reply);
    }

    function get(path as String, type as Communications.HttpResponseContentType, reply as Reply) as Void {
        var token = Storage.getValue(TOKEN);
        Communications.makeWebRequest(SERVER_URL + path, null, {
            :method => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => { "Authorization" => "Bearer " + (token instanceof String ? token : ""), "Accept" => "application/json" },
            :responseType => type
        }, reply);
    }
}
