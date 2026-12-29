import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

//! One message, or the code to pair with.
class MessageView extends WatchUi.View {
    private const GREEN = 0x00FF55;
    private const NIGHT = 0x000055;

    private var _message as String = "";
    private var _code as String?;
    private var _detail as String?;

    function initialize() {
        View.initialize();
    }

    function say(message as ResourceId) as Void {
        show(message, null, null);
    }

    function sayWithCode(message as ResourceId, number as Number) as Void {
        show(message, null, number.toString());
    }

    function showCode(code as String) as Void {
        show(Rez.Strings.PairTitle, code, null);
    }

    private function show(message as ResourceId, code as String?, detail as String?) as Void {
        _message = WatchUi.loadResource(message) as String;
        _code = code;
        _detail = detail;
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var center = dc.getWidth() / 2;
        var height = dc.getHeight();
        var middle = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.setColor(Graphics.COLOR_WHITE, NIGHT);
        dc.clear();
        var code = _code;
        if (code != null) {
            // The digits of a smaller watch may be wider than its screen.
            var font = dc.getTextWidthInPixels(code, Graphics.FONT_NUMBER_MEDIUM) < dc.getWidth() * 0.94 ? Graphics.FONT_NUMBER_MEDIUM : Graphics.FONT_NUMBER_MILD;
            dc.drawText(center, height * 0.24, Graphics.FONT_SMALL, _message, middle);
            dc.setColor(GREEN, Graphics.COLOR_TRANSPARENT);
            dc.drawText(center, height * 0.47, font, code, middle);
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(center, height * 0.74, Graphics.FONT_TINY, WatchUi.loadResource(Rez.Strings.PairWhere) as String, middle);
            return;
        }
        var area = Graphics.fitTextToArea(_message, Graphics.FONT_SMALL, dc.getWidth() * 0.78, height * 0.5, true);
        dc.drawText(center, height / 2, Graphics.FONT_SMALL, area == null ? _message : area, middle);
        var detail = _detail;
        if (detail != null) {
            dc.setColor(GREEN, Graphics.COLOR_TRANSPARENT);
            dc.drawText(center, height * 0.85, Graphics.FONT_XTINY, detail, middle);
        }
    }
}

class MessageDelegate extends WatchUi.BehaviorDelegate {
    private var _flow as Flow;

    function initialize(flow as Flow) {
        BehaviorDelegate.initialize();
        _flow = flow;
    }

    function onSelect() as Boolean {
        _flow.start();
        return true;
    }
}

class ItemsDelegate extends WatchUi.Menu2InputDelegate {
    private var _flow as Flow;

    function initialize(flow as Flow) {
        Menu2InputDelegate.initialize();
        _flow = flow;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId() as [String, Boolean];
        _flow.choose(id[0], id[1]);
    }

    function onBack() as Void {
        _flow.onMenuBack();
    }
}
