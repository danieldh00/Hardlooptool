import Toybox.Application.Storage;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.PersistedContent;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

//! What happens in the app: pair, list, download, start.
class Flow {
    //! A code is valid for ten minutes on the server.
    private const CHECK_MS = 4000;
    private const MAX_CHECKS = 145;

    private var _screen as MessageView;
    private var _timer as Timer.Timer = new Timer.Timer();
    private var _checks as Number = 0;
    private var _pairing as Boolean = false;
    private var _busy as Boolean = false;
    private var _menuOpen as Boolean = false;
    private var _course as Boolean = false;

    function initialize(screen as MessageView) {
        _screen = screen;
    }

    function start() as Void {
        if (_busy || _pairing) {
            return;
        }
        _busy = true;
        _screen.say(Rez.Strings.Loading);
        if (Api.isPaired()) {
            Api.items(method(:onItems));
        } else {
            Api.pair(method(:onPair));
        }
    }

    function stop() as Void {
        // The token stays: the code may just have been typed. If not, the next start gets a 401 and shows a new code.
        _timer.stop();
    }

    function onPair(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        _busy = false;
        if (code != 200 || !(data instanceof Dictionary)) {
            fail(code);
            return;
        }
        var shown = data["code"];
        var token = data["token"];
        if (!(shown instanceof String) || !(token instanceof String)) {
            fail(code);
            return;
        }
        Storage.setValue(Api.TOKEN, token);
        _pairing = true;
        _checks = 0;
        _screen.showCode(shown);
        _timer.start(method(:check), CHECK_MS, true);
    }

    //! Asks whether the code was typed in the app.
    function check() as Void {
        if (_busy) {
            return;
        }
        _checks++;
        if (_checks > MAX_CHECKS) {
            endPairing();
            Storage.deleteValue(Api.TOKEN);
            _screen.say(Rez.Strings.PairExpired);
            return;
        }
        _busy = true;
        Api.items(method(:onItems));
    }

    function onItems(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        _busy = false;
        if (_pairing && code != 200) {
            // Not typed yet, or a moment without the phone: the next check tries again.
            return;
        }
        endPairing();
        if (code == 401) {
            Storage.deleteValue(Api.TOKEN);
            start();
            return;
        }
        var items = data instanceof Dictionary ? data["items"] : null;
        if (code != 200 || !(items instanceof Array)) {
            fail(code);
            return;
        }
        var menu = new WatchUi.Menu2({ :title => Rez.Strings.AppName });
        for (var i = 0; i < items.size(); i++) {
            var item = (items as Array<Object?>)[i];
            if (item instanceof Dictionary) {
                var isCourse = "course".equals(item["kind"] as Object?);
                menu.addItem(new WatchUi.MenuItem(text(item["name"] as Object?), text(item["when"] as Object?), [text(item["id"] as Object?), isCourse], null));
            }
        }
        _menuOpen = true;
        WatchUi.pushView(menu, new ItemsDelegate(self), WatchUi.SLIDE_LEFT);
    }

    //! Back from the list: there is nothing behind it to look at.
    function onMenuBack() as Void {
        System.exit();
    }

    function choose(id as String, isCourse as Boolean) as Void {
        if (_busy) {
            return;
        }
        _busy = true;
        _course = isCourse;
        closeMenu();
        _screen.say(Rez.Strings.Sending);
        Api.download(id, method(:onFile));
    }

    function onFile(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        _busy = false;
        if (code == 401) {
            Storage.deleteValue(Api.TOKEN);
            start();
            return;
        }
        if (code != 200) {
            fail(code);
            return;
        }
        var content = data instanceof PersistedContent.Iterator ? data.next() : null;
        if (content == null) {
            _screen.say(Rez.Strings.Unreadable);
            return;
        }
        removeOlder(content.getName(), content.getId());
        System.exitTo(content.toIntent());
    }

    //! Fetching the same training again would leave a second one on the watch.
    private function removeOlder(name as String, id as Number) as Void {
        var stored = _course ? PersistedContent.getAppCourses() : PersistedContent.getAppWorkouts();
        var old = [] as Array<PersistedContent.Content>;
        var item = stored.next();
        while (item != null) {
            if (item.getId() != id && item.getName().equals(name)) {
                old.add(item as PersistedContent.Content);
            }
            item = stored.next();
        }
        for (var i = 0; i < old.size(); i++) {
            old[i].remove();
        }
    }

    private function closeMenu() as Void {
        if (_menuOpen) {
            _menuOpen = false;
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        }
    }

    private function endPairing() as Void {
        _timer.stop();
        _pairing = false;
    }

    private function fail(code as Number) as Void {
        if (code == Communications.BLE_CONNECTION_UNAVAILABLE) {
            _screen.say(Rez.Strings.NoPhone);
        } else if (code == Communications.STORAGE_FULL) {
            _screen.say(Rez.Strings.Full);
        } else if (code == 404) {
            _screen.say(Rez.Strings.Gone);
        } else {
            _screen.sayWithCode(Rez.Strings.Failed, code);
        }
    }

    private function text(value as Object?) as String {
        return value instanceof String ? value : "";
    }
}
